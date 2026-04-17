import { schema } from '@talklick/db';
import {
  ApiError,
  CreateConversationInputSchema,
  newConversationId,
  UpdateMySettingsInputSchema,
} from '@talklick/shared';
import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { getDb } from '../lib/db-context';
import { appendEvent, requireActiveMember } from '../services/events';

export const conversations = new Hono<HonoEnv>();

/**
 * List the current actor's conversations, most recently active first.
 *
 *   ?limit   — page size, max 200 (default 50)
 *   ?cursor  — ISO timestamp from the previous page's `next_cursor`
 *
 * Each row carries its per-actor `unread_count`, computed as the number of
 * foreign (actor_id ≠ me) non-withdrawn events with seq greater than this
 * member's last_read_event_id.
 */
conversations.get('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50), 1), 200);
  const cursor = c.req.query('cursor');
  const cursorDate = cursor ? new Date(cursor) : null;
  if (cursorDate && Number.isNaN(cursorDate.getTime())) {
    throw ApiError.badRequest('cursor must be an ISO timestamp');
  }

  const unreadSubq = sql<number>`(
    SELECT COUNT(*)::int
    FROM ${schema.events} ev
    WHERE ev.conversation_id = ${schema.conversations.id}
      AND ev.actor_id <> ${actorId}
      AND ev.event_seq > COALESCE(${schema.conversationMembers.lastReadEventId}, 0)
      AND ev.withdrawn_at IS NULL
      AND ev.moderation_deleted_at IS NULL
  )`;

  const rows = await db
    .select({
      conv: schema.conversations,
      pinned: schema.conversationMembers.pinned,
      mutedUntil: schema.conversationMembers.mutedUntil,
      unread: unreadSubq.as('unread'),
    })
    .from(schema.conversationMembers)
    .innerJoin(
      schema.conversations,
      eq(schema.conversations.id, schema.conversationMembers.conversationId),
    )
    .where(
      and(
        eq(schema.conversationMembers.actorId, actorId),
        isNull(schema.conversationMembers.leftAt),
        eq(schema.conversationMembers.hiddenFromList, false),
        cursorDate ? lt(schema.conversations.lastEventAt, cursorDate) : undefined,
      ),
    )
    .orderBy(desc(schema.conversations.lastEventAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const tail = page[page.length - 1];
  const nextCursor = hasMore && tail ? tail.conv.lastEventAt.toISOString() : null;

  return c.json({
    conversations: page.map(({ conv, pinned, mutedUntil, unread }) => ({
      ...toConversationJson(conv),
      pinned,
      muted_until: mutedUntil?.toISOString() ?? null,
      unread_count: Number(unread),
    })),
    next_cursor: nextCursor,
  });
});

conversations.post('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const input = CreateConversationInputSchema.parse(await c.req.json());

  if (input.type === 'direct') {
    // Require friendship
    const [smaller, larger] =
      actorId < input.participant_actor_id
        ? [actorId, input.participant_actor_id]
        : [input.participant_actor_id, actorId];
    const fr = await db
      .select()
      .from(schema.friendships)
      .where(and(eq(schema.friendships.actorAId, smaller), eq(schema.friendships.actorBId, larger)))
      .limit(1);
    if (!fr[0] || fr[0].status !== 'active') {
      throw ApiError.forbidden('NOT_FRIENDS', 'Must be friends to start a direct conversation');
    }

    // Check existing
    const existing = await db
      .select({ id: schema.conversations.id })
      .from(schema.conversations)
      .innerJoin(
        schema.conversationMembers,
        eq(schema.conversationMembers.conversationId, schema.conversations.id),
      )
      .where(
        and(
          eq(schema.conversations.type, 'direct'),
          eq(schema.conversationMembers.actorId, actorId),
          isNull(schema.conversationMembers.leftAt),
        ),
      );
    for (const e of existing) {
      const otherMembers = await db
        .select({ actorId: schema.conversationMembers.actorId })
        .from(schema.conversationMembers)
        .where(eq(schema.conversationMembers.conversationId, e.id));
      if (otherMembers.some((m) => m.actorId === input.participant_actor_id)) {
        const row = await db
          .select()
          .from(schema.conversations)
          .where(eq(schema.conversations.id, e.id))
          .limit(1);
        if (row[0]) return c.json(toConversationJson(row[0]));
      }
    }

    const id = newConversationId();
    const now = new Date();
    await db.insert(schema.conversations).values({
      id,
      type: 'direct',
      createdBy: actorId,
      lastEventAt: now,
      createdAt: now,
    });
    await db.insert(schema.conversationMembers).values([
      { conversationId: id, actorId },
      { conversationId: id, actorId: input.participant_actor_id },
    ]);
    const [row] = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, id))
      .limit(1);
    if (!row) throw ApiError.internal('Conversation row disappeared after insert');
    return c.json(toConversationJson(row));
  }

  // Group
  const id = newConversationId();
  const now = new Date();
  await db.insert(schema.conversations).values({
    id,
    type: 'group',
    groupName: input.group_name,
    groupDescription: input.group_description ?? null,
    isDiscoverable: input.is_discoverable ?? false,
    createdBy: actorId,
    lastEventAt: now,
    createdAt: now,
  });
  const members = [
    { conversationId: id, actorId, role: 'owner' as const },
    ...input.initial_members
      .filter((m) => m !== actorId)
      .map((m) => ({ conversationId: id, actorId: m, role: 'member' as const })),
  ];
  await db.insert(schema.conversationMembers).values(members);

  const [row] = await db
    .select()
    .from(schema.conversations)
    .where(eq(schema.conversations.id, id))
    .limit(1);
  if (!row) throw ApiError.internal('Conversation row disappeared after insert');
  return c.json(toConversationJson(row));
});

conversations.get('/:id', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireActiveMember(db, id, actorId);

  const [conv] = await db
    .select()
    .from(schema.conversations)
    .where(eq(schema.conversations.id, id))
    .limit(1);
  if (!conv) throw ApiError.notFound('conversation');

  const members = await db
    .select({
      actorId: schema.conversationMembers.actorId,
      role: schema.conversationMembers.role,
      joinedAt: schema.conversationMembers.joinedAt,
      leftAt: schema.conversationMembers.leftAt,
      groupNickname: schema.conversationMembers.groupNickname,
      handle: schema.actors.handle,
      displayName: schema.actors.displayName,
      avatarUrl: schema.actors.avatarUrl,
      type: schema.actors.type,
    })
    .from(schema.conversationMembers)
    .innerJoin(schema.actors, eq(schema.actors.id, schema.conversationMembers.actorId))
    .where(eq(schema.conversationMembers.conversationId, id));

  const mySettings = members.find((m) => m.actorId === actorId);

  return c.json({
    ...toConversationJson(conv),
    members: members.map((m) => ({
      actor_id: m.actorId,
      handle: m.handle,
      display_name: m.displayName,
      avatar_url: m.avatarUrl,
      type: m.type,
      role: m.role,
      joined_at: m.joinedAt.toISOString(),
      left_at: m.leftAt?.toISOString() ?? null,
      group_nickname: m.groupNickname,
    })),
    my_settings: {
      muted_until: null,
      pinned: false,
      hidden_from_list: false,
      remark: null,
      group_nickname: mySettings?.groupNickname ?? null,
      last_read_event_id: null,
    },
  });
});

conversations.patch('/:id/my-settings', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = UpdateMySettingsInputSchema.parse(await c.req.json());

  await requireActiveMember(db, id, actorId);

  const update: Partial<typeof schema.conversationMembers.$inferInsert> = {};
  if (input.muted_until !== undefined)
    update.mutedUntil = input.muted_until ? new Date(input.muted_until) : null;
  if (input.pinned !== undefined) update.pinned = input.pinned;
  if (input.hidden_from_list !== undefined) update.hiddenFromList = input.hidden_from_list;
  if (input.remark !== undefined) update.remark = input.remark;
  if (input.group_nickname !== undefined) update.groupNickname = input.group_nickname;

  await db
    .update(schema.conversationMembers)
    .set(update)
    .where(
      and(
        eq(schema.conversationMembers.conversationId, id),
        eq(schema.conversationMembers.actorId, actorId),
      ),
    );
  return c.body(null, 204);
});

conversations.delete('/:id', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  await db
    .update(schema.conversationMembers)
    .set({ hiddenFromList: true })
    .where(
      and(
        eq(schema.conversationMembers.conversationId, id),
        eq(schema.conversationMembers.actorId, actorId),
      ),
    );
  return c.body(null, 204);
});

conversations.post('/:id/clear', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  await requireActiveMember(db, id, actorId);
  await appendEvent(db, {
    conversationId: id,
    actorId,
    type: 'conversation.cleared',
    payload: { cleared_by_actor_id: actorId },
  });
  return c.body(null, 204);
});

function toConversationJson(conv: typeof schema.conversations.$inferSelect) {
  return {
    id: conv.id,
    type: conv.type,
    group_name: conv.groupName,
    group_avatar_url: conv.groupAvatarUrl,
    group_description: conv.groupDescription,
    group_announcement: conv.groupAnnouncement,
    is_discoverable: conv.isDiscoverable,
    created_at: conv.createdAt.toISOString(),
    created_by: conv.createdBy,
    last_event_at: conv.lastEventAt.toISOString(),
    dissolved_at: conv.dissolvedAt?.toISOString() ?? null,
  };
}
