import { Hono } from 'hono';
import { and, eq, inArray, or } from 'drizzle-orm';
import {
  ApiError,
  AcceptFriendRequestInputSchema,
  SendFriendRequestInputSchema,
  UpdateFriendInputSchema,
  newConversationId,
  newFriendRequestId,
} from '@talklick/shared';
import { schema } from '@talklick/db';
import { getDb } from '../lib/db-context';
import { appendEvent } from '../services/events';
import type { HonoEnv } from '../env';

export const friends = new Hono<HonoEnv>();

// GET /v1/friends
friends.get('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');

  const rows = await db
    .select({
      a: schema.friendships.actorAId,
      b: schema.friendships.actorBId,
      status: schema.friendships.status,
      establishedAt: schema.friendships.establishedAt,
      remarkFromA: schema.friendships.remarkFromA,
      remarkFromB: schema.friendships.remarkFromB,
      tagsFromA: schema.friendships.tagsFromA,
      tagsFromB: schema.friendships.tagsFromB,
      pinnedByA: schema.friendships.pinnedByA,
      pinnedByB: schema.friendships.pinnedByB,
      mutedByAUntil: schema.friendships.mutedByAUntil,
      mutedByBUntil: schema.friendships.mutedByBUntil,
    })
    .from(schema.friendships)
    .where(
      and(
        or(eq(schema.friendships.actorAId, actorId), eq(schema.friendships.actorBId, actorId)),
        eq(schema.friendships.status, 'active'),
      ),
    );

  if (rows.length === 0) return c.json({ friends: [] });

  const otherIds = rows.map((r) => (r.a === actorId ? r.b : r.a));
  const actors = await db
    .select()
    .from(schema.actors)
    .where(inArray(schema.actors.id, otherIds));
  const actorMap = new Map(actors.map((a) => [a.id, a]));

  // Who is my agent (i.e., I own them)?
  const myAgents = await db
    .select({ actorId: schema.agents.actorId })
    .from(schema.agents)
    .where(eq(schema.agents.ownerId, actorId));
  const myAgentIds = new Set(myAgents.map((a) => a.actorId));

  const friendsList = rows.map((r) => {
    const otherId = r.a === actorId ? r.b : r.a;
    const other = actorMap.get(otherId);
    if (!other) return null;
    const fromA = r.a === actorId;
    return {
      actor_id: other.id,
      handle: other.handle,
      display_name: other.displayName,
      avatar_url: other.avatarUrl,
      type: other.type,
      is_owner: other.type === 'agent' && myAgentIds.has(other.id),
      established_at: r.establishedAt.toISOString(),
      remark: fromA ? r.remarkFromA : r.remarkFromB,
      tags: fromA ? r.tagsFromA : r.tagsFromB,
      pinned: fromA ? r.pinnedByA : r.pinnedByB,
      muted_until: (fromA ? r.mutedByAUntil : r.mutedByBUntil)?.toISOString() ?? null,
    };
  });
  return c.json({ friends: friendsList.filter(Boolean) });
});

// POST /v1/friends/requests
friends.post('/requests', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const input = SendFriendRequestInputSchema.parse(await c.req.json());

  if (input.to_actor_id === actorId) {
    throw ApiError.badRequest('Cannot send friend request to self');
  }

  // Check existing friendship
  const [smaller, larger] =
    actorId < input.to_actor_id ? [actorId, input.to_actor_id] : [input.to_actor_id, actorId];
  const existing = await db
    .select()
    .from(schema.friendships)
    .where(and(eq(schema.friendships.actorAId, smaller), eq(schema.friendships.actorBId, larger)))
    .limit(1);
  if (existing[0] && existing[0].status === 'active') {
    throw ApiError.conflict('ALREADY_FRIENDS', 'Already friends');
  }

  // Check pending request
  const pending = await db
    .select()
    .from(schema.friendRequests)
    .where(
      and(
        eq(schema.friendRequests.fromActorId, actorId),
        eq(schema.friendRequests.toActorId, input.to_actor_id),
        eq(schema.friendRequests.status, 'pending'),
      ),
    )
    .limit(1);
  if (pending[0]) {
    throw ApiError.conflict('REQUEST_PENDING', 'Already pending request');
  }

  const id = newFriendRequestId();
  await db.insert(schema.friendRequests).values({
    id,
    fromActorId: actorId,
    toActorId: input.to_actor_id,
    message: input.message ?? null,
    status: 'pending',
  });

  return c.json({ request_id: id, status: 'pending' }, 201);
});

// GET /v1/friends/requests
friends.get('/requests', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const direction = c.req.query('direction') ?? 'incoming';
  const status = c.req.query('status');

  const where = [];
  where.push(
    direction === 'outgoing'
      ? eq(schema.friendRequests.fromActorId, actorId)
      : eq(schema.friendRequests.toActorId, actorId),
  );
  if (status && status !== 'all') {
    where.push(eq(schema.friendRequests.status, status as 'pending' | 'accepted' | 'rejected' | 'expired'));
  }

  const rows = await db
    .select()
    .from(schema.friendRequests)
    .where(and(...where));

  const actorIds = [
    ...new Set(rows.flatMap((r) => [r.fromActorId, r.toActorId])),
  ];
  const actors = actorIds.length
    ? await db.select().from(schema.actors).where(inArray(schema.actors.id, actorIds))
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const toRef = (id: string) => {
    const a = actorMap.get(id);
    return a
      ? {
          actor_id: a.id,
          handle: a.handle,
          display_name: a.displayName,
          avatar_url: a.avatarUrl,
          type: a.type,
        }
      : { actor_id: id, handle: '@unknown', display_name: 'Unknown', type: 'human' as const };
  };

  return c.json({
    requests: rows.map((r) => ({
      id: r.id,
      from_actor: toRef(r.fromActorId),
      to_actor: toRef(r.toActorId),
      message: r.message,
      status: r.status,
      response_message: r.responseMessage,
      created_at: r.createdAt.toISOString(),
      responded_at: r.respondedAt?.toISOString() ?? null,
    })),
  });
});

// POST /v1/friends/requests/:id/accept
friends.post('/requests/:id/accept', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = AcceptFriendRequestInputSchema.partial().parse(
    await c.req.json().catch(() => ({})),
  );

  const [req] = await db
    .select()
    .from(schema.friendRequests)
    .where(eq(schema.friendRequests.id, id))
    .limit(1);
  if (!req) throw ApiError.notFound('friend_request');
  if (req.toActorId !== actorId) throw ApiError.forbidden('UNAUTHORIZED', 'Not your request');
  if (req.status !== 'pending') throw ApiError.conflict('INVALID_STATE', 'Not pending');

  // Create friendship
  const [smaller, larger] =
    req.fromActorId < req.toActorId
      ? [req.fromActorId, req.toActorId]
      : [req.toActorId, req.fromActorId];

  await db
    .insert(schema.friendships)
    .values({
      actorAId: smaller,
      actorBId: larger,
      status: 'active',
    })
    .onConflictDoUpdate({
      target: [schema.friendships.actorAId, schema.friendships.actorBId],
      set: { status: 'active' },
    });

  await db
    .update(schema.friendRequests)
    .set({
      status: 'accepted',
      respondedAt: new Date(),
      responseMessage: input.message ?? null,
    })
    .where(eq(schema.friendRequests.id, id));

  // Create direct conversation
  const convId = newConversationId();
  const now = new Date();
  await db.insert(schema.conversations).values({
    id: convId,
    type: 'direct',
    createdBy: actorId,
    lastEventAt: now,
    createdAt: now,
  });
  await db.insert(schema.conversationMembers).values([
    { conversationId: convId, actorId: req.fromActorId },
    { conversationId: convId, actorId: req.toActorId },
  ]);
  await appendEvent(db, {
    conversationId: convId,
    actorId,
    type: 'friendship.established',
    payload: { via: 'friend_request' },
  });

  return c.json({ friendship_id: 1, conversation_id: convId });
});

// POST /v1/friends/requests/:id/reject
friends.post('/requests/:id/reject', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const [req] = await db
    .select()
    .from(schema.friendRequests)
    .where(eq(schema.friendRequests.id, id))
    .limit(1);
  if (!req) throw ApiError.notFound('friend_request');
  if (req.toActorId !== actorId) throw ApiError.forbidden('UNAUTHORIZED', 'Not your request');

  await db
    .update(schema.friendRequests)
    .set({ status: 'rejected', respondedAt: new Date() })
    .where(eq(schema.friendRequests.id, id));
  return c.body(null, 204);
});

// PATCH /v1/friends/:actorId
friends.patch('/:actorId', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const input = UpdateFriendInputSchema.parse(await c.req.json());

  const [smaller, larger] =
    actorId < otherId ? [actorId, otherId] : [otherId, actorId];
  const fromA = smaller === actorId;

  const update: Partial<typeof schema.friendships.$inferInsert> = {};
  if (fromA) {
    if (input.remark !== undefined) update.remarkFromA = input.remark;
    if (input.tags !== undefined) update.tagsFromA = input.tags;
    if (input.pinned !== undefined) update.pinnedByA = input.pinned;
    if (input.muted_until !== undefined) update.mutedByAUntil = input.muted_until ? new Date(input.muted_until) : null;
  } else {
    if (input.remark !== undefined) update.remarkFromB = input.remark;
    if (input.tags !== undefined) update.tagsFromB = input.tags;
    if (input.pinned !== undefined) update.pinnedByB = input.pinned;
    if (input.muted_until !== undefined) update.mutedByBUntil = input.muted_until ? new Date(input.muted_until) : null;
  }

  await db
    .update(schema.friendships)
    .set(update)
    .where(
      and(
        eq(schema.friendships.actorAId, smaller),
        eq(schema.friendships.actorBId, larger),
      ),
    );
  return c.body(null, 204);
});

// DELETE /v1/friends/:actorId
friends.delete('/:actorId', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');

  const [smaller, larger] =
    actorId < otherId ? [actorId, otherId] : [otherId, actorId];

  await db
    .delete(schema.friendships)
    .where(
      and(
        eq(schema.friendships.actorAId, smaller),
        eq(schema.friendships.actorBId, larger),
      ),
    );
  return c.body(null, 204);
});

// POST /v1/friends/:actorId/block
friends.post('/:actorId/block', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const [smaller, larger] =
    actorId < otherId ? [actorId, otherId] : [otherId, actorId];
  const blockStatus = smaller === actorId ? 'a_blocked_b' : 'b_blocked_a';

  await db
    .insert(schema.friendships)
    .values({ actorAId: smaller, actorBId: larger, status: blockStatus as never })
    .onConflictDoUpdate({
      target: [schema.friendships.actorAId, schema.friendships.actorBId],
      set: { status: blockStatus as never },
    });
  return c.body(null, 204);
});

// DELETE /v1/friends/:actorId/block
friends.delete('/:actorId/block', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const [smaller, larger] =
    actorId < otherId ? [actorId, otherId] : [otherId, actorId];

  await db
    .update(schema.friendships)
    .set({ status: 'active' })
    .where(
      and(
        eq(schema.friendships.actorAId, smaller),
        eq(schema.friendships.actorBId, larger),
      ),
    );
  return c.body(null, 204);
});
