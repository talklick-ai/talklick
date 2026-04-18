import {
  AcceptFriendRequestInputSchema,
  ApiError,
  newConversationId,
  newFriendRequestId,
  SendFriendRequestInputSchema,
  UpdateFriendInputSchema,
} from '@shared';
import { Hono } from 'hono';
import type { DbActor, DbFriendRequest, DbFriendship } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { appendEvent } from '../services/events';

export const friends = new Hono<HonoEnv>();

// GET /v1/friends
friends.get('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');

  const rows = await sql<DbFriendship[]>`
    SELECT * FROM friendships
     WHERE status = 'active'
       AND (actor_a_id = ${actorId} OR actor_b_id = ${actorId})`;

  // Owned agents are surfaced as first-class contacts even without an explicit
  // friendship row — they're always addressable by their owner and should show
  // up in the "Start a new chat" picker / Contacts "My Agents" section. We
  // fetch them upfront and merge with friendship-derived rows below.
  const myAgents = await sql<
    { actor_id: string }[]
  >`SELECT actor_id FROM agents WHERE owner_id = ${actorId}`;
  const myAgentIds = new Set(myAgents.map((a) => a.actor_id));

  const friendIds = rows.map((r) => (r.actor_a_id === actorId ? r.actor_b_id : r.actor_a_id));
  const allIds = Array.from(new Set([...friendIds, ...myAgentIds]));
  if (allIds.length === 0) return c.json({ friends: [] });

  const actors = await sql<DbActor[]>`
    SELECT * FROM actors WHERE id = ANY(${allIds}) AND deleted_at IS NULL`;
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const friendshipByOther = new Map(
    rows.map((r) => [r.actor_a_id === actorId ? r.actor_b_id : r.actor_a_id, r]),
  );

  const friendsList = allIds
    .map((otherId) => {
      const other = actorMap.get(otherId);
      if (!other) return null;
      const r = friendshipByOther.get(otherId);
      // Owned-only agent (no friendship row) still renders as a contact but
      // with all per-friendship knobs zeroed — remark/tags/pin/mute belong to
      // the friendship relation, not the actor.
      const fromA = r ? r.actor_a_id === actorId : true;
      return {
        actor_id: other.id,
        handle: other.handle,
        display_name: other.display_name,
        avatar_url: other.avatar_url,
        type: other.type,
        is_owner: other.type === 'agent' && myAgentIds.has(other.id),
        // Owned-only agents have no friendship row — fall back to the agent's
        // actor-creation timestamp, which naturally predates any friendship
        // and keeps the sort order sensible.
        established_at: r?.established_at ?? other.created_at,
        remark: r ? (fromA ? r.remark_from_a : r.remark_from_b) : null,
        tags: r ? (fromA ? r.tags_from_a : r.tags_from_b) : [],
        pinned: r ? (fromA ? r.pinned_by_a : r.pinned_by_b) : false,
        muted_until: r ? (fromA ? r.muted_by_a_until : r.muted_by_b_until) : null,
      };
    })
    .filter(Boolean);
  return c.json({ friends: friendsList });
});

// POST /v1/friends/requests
friends.post('/requests', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const input = SendFriendRequestInputSchema.parse(await c.req.json());

  if (input.to_actor_id === actorId) {
    throw ApiError.badRequest('Cannot send friend request to self');
  }

  // Deleted-target gate: the old friendship row (if any) was cascaded
  // out on retirement, so pending / already-friends checks below would
  // pass silently and we'd persist a request pointing at a tombstone.
  const target = await sql<{ deleted_at: string | null }[]>`
    SELECT deleted_at FROM actors WHERE id = ${input.to_actor_id} LIMIT 1`;
  if (!target[0]) throw ApiError.notFound('actor');
  if (target[0].deleted_at) {
    throw ApiError.gone('ACTOR_DELETED', 'This account has been deleted');
  }

  const [smaller, larger] =
    actorId < input.to_actor_id ? [actorId, input.to_actor_id] : [input.to_actor_id, actorId];

  const existing = await sql<
    Pick<DbFriendship, 'status'>[]
  >`SELECT status FROM friendships WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger} LIMIT 1`;
  if (existing[0]?.status === 'active') {
    throw ApiError.conflict('ALREADY_FRIENDS', 'Already friends');
  }

  const pending = await sql<{ id: string }[]>`SELECT id FROM friend_requests
      WHERE from_actor_id = ${actorId}
        AND to_actor_id = ${input.to_actor_id}
        AND status = 'pending'
      LIMIT 1`;
  if (pending[0]) {
    throw ApiError.conflict('REQUEST_PENDING', 'Already pending request');
  }

  const id = newFriendRequestId();
  await sql`INSERT INTO friend_requests (id, from_actor_id, to_actor_id, message, status)
    VALUES (${id}, ${actorId}, ${input.to_actor_id}, ${input.message ?? null}, 'pending')`;

  return c.json({ request_id: id, status: 'pending' }, 201);
});

// GET /v1/friends/requests
friends.get('/requests', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const direction = c.req.query('direction') ?? 'incoming';
  const status = c.req.query('status');
  const hasStatus = status && status !== 'all';

  const outgoing = direction === 'outgoing';
  const rows = await sql<DbFriendRequest[]>`
    SELECT * FROM friend_requests
     WHERE (CASE WHEN ${outgoing}::boolean THEN from_actor_id ELSE to_actor_id END) = ${actorId}
       AND (${!hasStatus}::boolean OR status = ${(status ?? null) as string | null})`;

  const actorIds = [...new Set(rows.flatMap((r) => [r.from_actor_id, r.to_actor_id]))];
  const actors = actorIds.length
    ? await sql<DbActor[]>`SELECT * FROM actors WHERE id = ANY(${actorIds})`
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, a]));
  const toRef = (id: string) => {
    const a = actorMap.get(id);
    return a
      ? {
          actor_id: a.id,
          handle: a.handle,
          display_name: a.display_name,
          avatar_url: a.avatar_url,
          type: a.type,
          deleted_at: a.deleted_at,
        }
      : {
          actor_id: id,
          handle: '@unknown',
          display_name: 'Unknown',
          type: 'human' as const,
          deleted_at: null,
        };
  };

  return c.json({
    requests: rows.map((r) => ({
      id: r.id,
      from_actor: toRef(r.from_actor_id),
      to_actor: toRef(r.to_actor_id),
      message: r.message,
      status: r.status,
      response_message: r.response_message,
      created_at: r.created_at,
      responded_at: r.responded_at,
    })),
  });
});

// POST /v1/friends/requests/:id/accept
friends.post('/requests/:id/accept', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = AcceptFriendRequestInputSchema.partial().parse(
    await c.req.json().catch(() => ({})),
  );

  const reqs = await sql<DbFriendRequest[]>`SELECT * FROM friend_requests WHERE id = ${id} LIMIT 1`;
  const req = reqs[0];
  if (!req) throw ApiError.notFound('friend_request');
  if (req.to_actor_id !== actorId) throw ApiError.forbidden('UNAUTHORIZED', 'Not your request');
  if (req.status !== 'pending') throw ApiError.conflict('INVALID_STATE', 'Not pending');

  const [smaller, larger] =
    req.from_actor_id < req.to_actor_id
      ? [req.from_actor_id, req.to_actor_id]
      : [req.to_actor_id, req.from_actor_id];

  await sql`INSERT INTO friendships (actor_a_id, actor_b_id, status)
    VALUES (${smaller}, ${larger}, 'active')
    ON CONFLICT (actor_a_id, actor_b_id) DO UPDATE SET status = 'active'`;

  await sql`UPDATE friend_requests
    SET status = 'accepted', responded_at = now(), response_message = ${input.message ?? null}
    WHERE id = ${id}`;

  const convId = newConversationId();
  await sql`INSERT INTO conversations (id, type, created_by)
    VALUES (${convId}, 'direct', ${actorId})`;
  await sql`INSERT INTO conversation_members (conversation_id, actor_id)
    VALUES (${convId}, ${req.from_actor_id}), (${convId}, ${req.to_actor_id})`;
  await appendEvent(sql, {
    conversationId: convId,
    actorId,
    type: 'friendship.established',
    payload: { via: 'friend_request' },
  });

  return c.json({ friendship_id: 1, conversation_id: convId });
});

// POST /v1/friends/requests/:id/reject
friends.post('/requests/:id/reject', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const reqs = await sql<
    Pick<DbFriendRequest, 'to_actor_id'>[]
  >`SELECT to_actor_id FROM friend_requests WHERE id = ${id} LIMIT 1`;
  const req = reqs[0];
  if (!req) throw ApiError.notFound('friend_request');
  if (req.to_actor_id !== actorId) throw ApiError.forbidden('UNAUTHORIZED', 'Not your request');

  await sql`UPDATE friend_requests SET status = 'rejected', responded_at = now() WHERE id = ${id}`;
  return c.body(null, 204);
});

// PATCH /v1/friends/:actorId
friends.patch('/:actorId', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const input = UpdateFriendInputSchema.parse(await c.req.json());

  const [smaller, larger] = actorId < otherId ? [actorId, otherId] : [otherId, actorId];
  const fromA = smaller === actorId;
  const mutedUntilValue = input.muted_until === undefined ? null : input.muted_until;

  if (fromA) {
    await sql`UPDATE friendships SET
      remark_from_a     = CASE WHEN ${input.remark !== undefined}::boolean THEN ${input.remark ?? null} ELSE remark_from_a END,
      tags_from_a       = COALESCE(${(input.tags ?? null) as unknown as string[] | null}, tags_from_a),
      pinned_by_a       = COALESCE(${input.pinned ?? null}, pinned_by_a),
      muted_by_a_until  = CASE WHEN ${input.muted_until !== undefined}::boolean THEN ${mutedUntilValue}::timestamptz ELSE muted_by_a_until END
      WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger}`;
  } else {
    await sql`UPDATE friendships SET
      remark_from_b     = CASE WHEN ${input.remark !== undefined}::boolean THEN ${input.remark ?? null} ELSE remark_from_b END,
      tags_from_b       = COALESCE(${(input.tags ?? null) as unknown as string[] | null}, tags_from_b),
      pinned_by_b       = COALESCE(${input.pinned ?? null}, pinned_by_b),
      muted_by_b_until  = CASE WHEN ${input.muted_until !== undefined}::boolean THEN ${mutedUntilValue}::timestamptz ELSE muted_by_b_until END
      WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger}`;
  }
  return c.body(null, 204);
});

// DELETE /v1/friends/:actorId
friends.delete('/:actorId', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');

  const [smaller, larger] = actorId < otherId ? [actorId, otherId] : [otherId, actorId];

  await sql`DELETE FROM friendships WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger}`;
  return c.body(null, 204);
});

// POST /v1/friends/:actorId/block
friends.post('/:actorId/block', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const [smaller, larger] = actorId < otherId ? [actorId, otherId] : [otherId, actorId];
  const blockStatus = smaller === actorId ? 'a_blocked_b' : 'b_blocked_a';

  await sql`INSERT INTO friendships (actor_a_id, actor_b_id, status)
    VALUES (${smaller}, ${larger}, ${blockStatus})
    ON CONFLICT (actor_a_id, actor_b_id) DO UPDATE SET status = EXCLUDED.status`;
  return c.body(null, 204);
});

// DELETE /v1/friends/:actorId/block
friends.delete('/:actorId/block', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const otherId = c.req.param('actorId');
  const [smaller, larger] = actorId < otherId ? [actorId, otherId] : [otherId, actorId];

  await sql`UPDATE friendships SET status = 'active'
    WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger}`;
  return c.body(null, 204);
});
