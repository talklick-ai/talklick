import {
  ApiError,
  canWithdraw,
  MESSAGE_WITHDRAW_WINDOW_SEC,
  SendMessageInputSchema,
} from '@shared';
import { Hono } from 'hono';
import type { DbActor, DbEvent } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { appendEvent, listEvents, requireActiveMember, requireLivePeer } from '../services/events';
import { dispatchPushForEvent } from '../services/push-dispatch';
import { broadcastEventToRoom } from '../services/room-broadcast';
import { broadcastEventToAgentRuntimes } from '../services/runtime-broadcast';

export const conversationEvents = new Hono<HonoEnv>();

// GET /v1/conversations/:id/events
conversationEvents.get('/:id/events', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  const before = c.req.query('before');
  const after = c.req.query('after');
  const typesParam = c.req.query('types');

  await requireActiveMember(sql, id, actorId);

  const { events, hasMoreBefore, hasMoreAfter } = await listEvents(sql, {
    conversationId: id,
    limit,
    before,
    after,
    types: typesParam ? typesParam.split(',').filter(Boolean) : undefined,
  });

  // Fetch actors referenced by this page in a single round-trip.
  const actorIds = [...new Set(events.map((e) => e.actor_id))];
  const actors = actorIds.length
    ? await sql<
        Pick<DbActor, 'id' | 'handle' | 'display_name' | 'avatar_url' | 'type' | 'deleted_at'>[]
      >`SELECT id, handle, display_name, avatar_url, type, deleted_at
         FROM actors WHERE id = ANY(${actorIds})`
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  return c.json({
    events: events.map((e) => {
      const actor = actorMap.get(e.actor_id);
      return {
        id: e.id,
        event_seq: Number(e.event_seq),
        type: e.type,
        conversation_id: e.conversation_id,
        actor: actor
          ? {
              actor_id: actor.id,
              handle: actor.handle,
              display_name: actor.display_name,
              avatar_url: actor.avatar_url,
              type: actor.type,
              deleted_at: actor.deleted_at,
            }
          : {
              actor_id: e.actor_id,
              handle: '@unknown',
              display_name: 'Unknown',
              type: 'human',
              deleted_at: null,
            },
        created_at: e.created_at,
        payload: e.payload,
        in_reply_to_event_id: e.in_reply_to_event_id,
        triggers_notification: e.triggers_notification,
        streaming_state: e.streaming_state,
        partial_content: e.partial_content,
        withdrawn_at: e.withdrawn_at,
        client_id: e.client_id,
        reaction_counts: {
          like: Number(e.like_count),
          dislike: Number(e.dislike_count),
        },
      };
    }),
    has_more_before: hasMoreBefore,
    has_more_after: hasMoreAfter,
  });
});

// POST /v1/conversations/:id/messages
conversationEvents.post('/:id/messages', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = SendMessageInputSchema.parse(await c.req.json());

  await requireActiveMember(sql, id, actorId);
  await requireLivePeer(sql, id, actorId);

  const result = await appendEvent(sql, {
    conversationId: id,
    actorId,
    type: input.type,
    payload: input.payload,
    inReplyToEventId: input.in_reply_to_event_id ?? null,
    clientId: input.client_id ?? null,
  });

  dispatchPushForEvent(c, {
    conversationId: id,
    senderActorId: actorId,
    eventId: result.eventId,
    eventType: input.type,
    payload: input.payload,
  });

  c.executionCtx.waitUntil(broadcastEventToRoom(c.env, id, result.eventSeq).catch(() => undefined));

  // Fan out to agent-runtime WebSockets (OpenClaw et al.) in parallel with
  // the SPA broadcast. Every agent member except the sender gets the event.
  c.executionCtx.waitUntil(
    broadcastEventToAgentRuntimes(
      c.env,
      {
        listAgentRecipients: async (convId, excludeActorId) => {
          const rows = await sql<{ actor_id: string }[]>`
            SELECT cm.actor_id FROM conversation_members cm
              INNER JOIN actors a ON a.id = cm.actor_id
              WHERE cm.conversation_id = ${convId}
                AND cm.left_at IS NULL
                AND cm.actor_id <> ${excludeActorId}
                AND a.type = 'agent'
                AND a.deleted_at IS NULL`;
          return rows.map((r) => r.actor_id);
        },
        loadEventShape: async (eventId) => {
          const rows = await sql<
            {
              id: string;
              event_seq: number;
              conversation_id: string;
              conversation_type: 'direct' | 'group';
              type: string;
              actor_id: string;
              payload: unknown;
              in_reply_to_event_id: string | null;
              created_at: string;
            }[]
          >`SELECT e.id, e.event_seq, e.conversation_id, c.type AS conversation_type,
                   e.type, e.actor_id, e.payload, e.in_reply_to_event_id, e.created_at
              FROM events e
              INNER JOIN conversations c ON c.id = e.conversation_id
              WHERE e.id = ${eventId} LIMIT 1`;
          const row = rows[0];
          return row ? { ...row, event_seq: Number(row.event_seq) } : null;
        },
      },
      { conversationId: id, senderActorId: actorId, eventId: result.eventId },
    ).catch(() => undefined),
  );

  return c.json(
    { event_id: result.eventId, event_seq: result.eventSeq, created_at: result.createdAt },
    201,
  );
});

// GET /v1/conversations/:id/ws — WebSocket upgrade to the conversation's
// Durable Object. Membership is verified here; the DO trusts the upgrade
// once it receives it.
conversationEvents.get('/:id/ws', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected WebSocket upgrade', 426);
  }
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  await requireActiveMember(sql, id, actorId);

  const stubId = c.env.CONVERSATION_ROOMS.idFromName(id);
  const stub = c.env.CONVERSATION_ROOMS.get(stubId);
  return stub.fetch(c.req.raw);
});

// DELETE /v1/events/:id — withdraw
export const eventsRouter = new Hono<HonoEnv>();

eventsRouter.delete('/:id', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const rows = await sql<DbEvent[]>`SELECT * FROM events WHERE id = ${id} LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('event');

  if (row.actor_id !== actorId) {
    // Allow owner to withdraw their agent's messages
    const agents = await sql<
      { owner_id: string }[]
    >`SELECT owner_id FROM agents WHERE actor_id = ${row.actor_id} LIMIT 1`;
    if (agents[0]?.owner_id !== actorId) {
      throw ApiError.forbidden('UNAUTHORIZED', 'Can only withdraw own messages');
    }
  }

  if (
    !canWithdraw({
      id: row.id,
      event_seq: Number(row.event_seq),
      conversation_id: row.conversation_id,
      type: row.type,
      actor: { actor_id: row.actor_id, handle: '', display_name: '', type: 'human' },
      created_at: row.created_at,
      payload: row.payload as Record<string, unknown>,
      in_reply_to_event_id: row.in_reply_to_event_id,
      triggers_notification: row.triggers_notification,
      withdrawn_at: row.withdrawn_at,
    } as never)
  ) {
    throw new ApiError(
      'WITHDRAWAL_TIME_EXPIRED',
      `Cannot withdraw more than ${MESSAGE_WITHDRAW_WINDOW_SEC}s after send`,
      400,
    );
  }

  await sql`UPDATE events SET withdrawn_at = now(), withdrawn_by = ${actorId} WHERE id = ${id}`;

  const withdrawalEvent = await appendEvent(sql, {
    conversationId: row.conversation_id,
    actorId,
    type: 'message.withdrawn',
    payload: { original_event_id: id, withdrawn_by_owner: row.actor_id !== actorId },
  });

  return c.json({
    event_id_of_withdrawal: withdrawalEvent.eventId,
    created_at: withdrawalEvent.createdAt,
  });
});
