import { Hono } from 'hono';
import { eq, inArray } from 'drizzle-orm';
import {
  ApiError,
  DeferInputSchema,
  SendMessageInputSchema,
  SilentInputSchema,
  canWithdraw,
  MESSAGE_WITHDRAW_WINDOW_SEC,
} from '@talklick/shared';
import { schema } from '@talklick/db';
import { getDb } from '../lib/db-context';
import { appendEvent, listEvents, requireActiveMember } from '../services/events';
import type { HonoEnv } from '../env';

export const conversationEvents = new Hono<HonoEnv>();

// GET /v1/conversations/:id/events
conversationEvents.get('/:id/events', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  const before = c.req.query('before');
  const after = c.req.query('after');
  const typesParam = c.req.query('types');

  await requireActiveMember(db, id, actorId);

  const { events, hasMoreBefore, hasMoreAfter } = await listEvents(db, {
    conversationId: id,
    limit,
    before,
    after,
    types: typesParam ? typesParam.split(',').filter(Boolean) : undefined,
  });

  // Fetch actors referenced by this page in a single round-trip.
  const actorIds = [...new Set(events.map((e) => e.actorId))];
  const actors = actorIds.length
    ? await db
        .select({
          id: schema.actors.id,
          handle: schema.actors.handle,
          displayName: schema.actors.displayName,
          avatarUrl: schema.actors.avatarUrl,
          type: schema.actors.type,
        })
        .from(schema.actors)
        .where(inArray(schema.actors.id, actorIds))
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  return c.json({
    events: events.map((e) => {
      const actor = actorMap.get(e.actorId);
      return {
        id: e.id,
        event_seq: e.eventSeq,
        type: e.type,
        conversation_id: e.conversationId,
        actor: actor
          ? {
              actor_id: actor.id,
              handle: actor.handle,
              display_name: actor.displayName,
              avatar_url: actor.avatarUrl,
              type: actor.type,
            }
          : { actor_id: e.actorId, handle: '@unknown', display_name: 'Unknown', type: 'human' },
        created_at: e.createdAt.toISOString(),
        payload: e.payload,
        in_reply_to_event_id: e.inReplyToEventId,
        triggers_notification: e.triggersNotification,
        streaming_state: e.streamingState,
        partial_content: e.partialContent,
        withdrawn_at: e.withdrawnAt?.toISOString() ?? null,
        reaction_counts: {
          like: e.likeCount,
          dislike: e.dislikeCount,
        },
      };
    }),
    has_more_before: hasMoreBefore,
    has_more_after: hasMoreAfter,
  });
});

// POST /v1/conversations/:id/messages
conversationEvents.post('/:id/messages', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = SendMessageInputSchema.parse(await c.req.json());

  await requireActiveMember(db, id, actorId);

  const result = await appendEvent(db, {
    conversationId: id,
    actorId,
    type: input.type,
    payload: input.payload,
    inReplyToEventId: input.in_reply_to_event_id ?? null,
    clientId: input.client_id ?? null,
  });

  return c.json(
    {
      event_id: result.eventId,
      event_seq: result.eventSeq,
      created_at: result.createdAt.toISOString(),
    },
    201,
  );
});

// POST /v1/conversations/:id/silent
conversationEvents.post('/:id/silent', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = SilentInputSchema.parse(await c.req.json());

  await requireActiveMember(db, id, actorId);

  const result = await appendEvent(db, {
    conversationId: id,
    actorId,
    type: 'agent.silent',
    payload: input,
  });

  return c.json(
    {
      event_id: result.eventId,
      event_seq: result.eventSeq,
      created_at: result.createdAt.toISOString(),
    },
    201,
  );
});

// POST /v1/conversations/:id/defer
conversationEvents.post('/:id/defer', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = DeferInputSchema.parse(await c.req.json());

  await requireActiveMember(db, id, actorId);

  const result = await appendEvent(db, {
    conversationId: id,
    actorId,
    type: 'agent.deferred',
    payload: input,
  });

  return c.json(
    {
      event_id: result.eventId,
      event_seq: result.eventSeq,
      created_at: result.createdAt.toISOString(),
      scheduled_trigger_at: input.defer_until,
    },
    201,
  );
});

// DELETE /v1/events/:id — withdraw
export const eventsRouter = new Hono<HonoEnv>();

eventsRouter.delete('/:id', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const [row] = await db
    .select()
    .from(schema.events)
    .where(eq(schema.events.id, id))
    .limit(1);
  if (!row) throw ApiError.notFound('event');

  if (row.actorId !== actorId) {
    // Allow owner to withdraw their agent's messages
    const [agent] = await db
      .select({ ownerId: schema.agents.ownerId })
      .from(schema.agents)
      .where(eq(schema.agents.actorId, row.actorId))
      .limit(1);
    if (!agent || agent.ownerId !== actorId) {
      throw ApiError.forbidden('UNAUTHORIZED', 'Can only withdraw own messages');
    }
  }

  // Time check
  const asSharedEvent = {
    id: row.id,
    event_seq: row.eventSeq,
    conversation_id: row.conversationId,
    type: row.type,
    actor: {
      actor_id: row.actorId,
      handle: '',
      display_name: '',
      type: 'human' as const,
    },
    created_at: row.createdAt.toISOString(),
    payload: row.payload as Record<string, unknown>,
    in_reply_to_event_id: row.inReplyToEventId,
    triggers_notification: row.triggersNotification,
    withdrawn_at: row.withdrawnAt?.toISOString() ?? null,
  };
  if (!canWithdraw(asSharedEvent as never)) {
    throw new ApiError(
      'WITHDRAWAL_TIME_EXPIRED',
      `Cannot withdraw more than ${MESSAGE_WITHDRAW_WINDOW_SEC}s after send`,
      400,
    );
  }

  await db
    .update(schema.events)
    .set({ withdrawnAt: new Date(), withdrawnBy: actorId })
    .where(eq(schema.events.id, id));

  const withdrawalEvent = await appendEvent(db, {
    conversationId: row.conversationId,
    actorId,
    type: 'message.withdrawn',
    payload: {
      original_event_id: id,
      withdrawn_by_owner: row.actorId !== actorId,
    },
  });

  return c.json({
    event_id_of_withdrawal: withdrawalEvent.eventId,
    created_at: withdrawalEvent.createdAt.toISOString(),
  });
});
