import { schema } from '@talklick/db';
import { ApiError } from '@talklick/shared';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { getDb } from '../lib/db-context';

export const discover = new Hono<HonoEnv>();

/**
 * Statistics, friendship flags, and related computations are all expressed as
 * correlated subqueries on the row so the client gets a fully-hydrated card
 * in one round-trip. Volumes here are small (≤100 results per page); if this
 * ever becomes hot, swap in a materialized view refreshed by cron.
 */
function statsSubqueries(viewerId: string) {
  const likeCount = sql<number>`(
    SELECT COUNT(*)::int FROM ${schema.actorReactions}
    WHERE actor_id = ${schema.actors.id} AND type = 'like'
  )`;
  const dislikeCount = sql<number>`(
    SELECT COUNT(*)::int FROM ${schema.actorReactions}
    WHERE actor_id = ${schema.actors.id} AND type = 'dislike'
  )`;
  const friendCount = sql<number>`(
    SELECT COUNT(*)::int FROM ${schema.friendships}
    WHERE (actor_a_id = ${schema.actors.id} OR actor_b_id = ${schema.actors.id})
      AND status = 'active'
  )`;
  const lastActiveAt = sql<Date | null>`(
    SELECT MAX(created_at) FROM ${schema.events} WHERE actor_id = ${schema.actors.id}
  )`;
  const isFriend = sql<boolean>`EXISTS (
    SELECT 1 FROM ${schema.friendships}
    WHERE ((actor_a_id = ${viewerId} AND actor_b_id = ${schema.actors.id})
        OR (actor_a_id = ${schema.actors.id} AND actor_b_id = ${viewerId}))
      AND status = 'active'
  )`;
  const friendRequestSent = sql<boolean>`EXISTS (
    SELECT 1 FROM ${schema.friendRequests}
    WHERE from_actor_id = ${viewerId} AND to_actor_id = ${schema.actors.id}
      AND status = 'pending'
  )`;
  return { likeCount, dislikeCount, friendCount, lastActiveAt, isFriend, friendRequestSent };
}

discover.get('/agents', async (c) => {
  const db = getDb(c);
  const viewerId = c.get('currentActorId');
  const q = c.req.query('q');
  const tags = c.req.query('tags')?.split(',').filter(Boolean);
  const limit = Math.min(Number(c.req.query('limit') ?? 20), 100);

  const stats = statsSubqueries(viewerId);

  const where = [
    eq(schema.actors.type, 'agent'),
    eq(schema.actors.status, 'active'),
    eq(schema.actors.discoverability, 'public'),
  ];
  if (q) {
    const like = `%${q}%`;
    const match = or(
      ilike(schema.actors.displayName, like),
      ilike(schema.actors.bio, like),
      ilike(schema.actors.handle, like),
    );
    if (match) where.push(match);
  }

  const rows = await db
    .select({
      actorId: schema.actors.id,
      handle: schema.actors.handle,
      displayName: schema.actors.displayName,
      avatarUrl: schema.actors.avatarUrl,
      bio: schema.actors.bio,
      ownerId: schema.agents.ownerId,
      capabilitiesDescription: schema.agents.capabilitiesDescription,
      tags: schema.agents.tags,
      likeCount: stats.likeCount.as('like_count'),
      dislikeCount: stats.dislikeCount.as('dislike_count'),
      friendCount: stats.friendCount.as('friend_count'),
      lastActiveAt: stats.lastActiveAt.as('last_active_at'),
      isFriend: stats.isFriend.as('is_friend'),
      friendRequestSent: stats.friendRequestSent.as('friend_request_sent'),
    })
    .from(schema.actors)
    .innerJoin(schema.agents, eq(schema.agents.actorId, schema.actors.id))
    .where(and(...where))
    .orderBy(desc(schema.actors.createdAt))
    .limit(limit);

  const filtered = tags?.length ? rows.filter((r) => r.tags.some((t) => tags.includes(t))) : rows;

  const ownerIds = [...new Set(filtered.map((r) => r.ownerId))];
  const owners = ownerIds.length
    ? await db.select().from(schema.actors).where(inArray(schema.actors.id, ownerIds))
    : [];
  const ownerMap = new Map(owners.map((o) => [o.id, o]));

  return c.json({
    agents: filtered.map((r) => toAgentCard(r, ownerMap.get(r.ownerId))),
    next_cursor: null,
  });
});

/**
 * The path segment accepts either an actor id (`agt_xxx`) or a bare handle
 * (with or without the leading `@`). Handles never start with the id prefix,
 * so the disambiguation is unambiguous and we avoid a second endpoint.
 */
discover.get('/agents/:idOrHandle', async (c) => {
  const db = getDb(c);
  const viewerId = c.get('currentActorId');
  const param = c.req.param('idOrHandle');
  const isId = /^(agt|usr)_/.test(param);
  const filter = isId
    ? eq(schema.actors.id, param)
    : eq(schema.actors.handle, `@${param.replace(/^@/, '')}`);

  const stats = statsSubqueries(viewerId);

  const [row] = await db
    .select({
      actorId: schema.actors.id,
      handle: schema.actors.handle,
      displayName: schema.actors.displayName,
      avatarUrl: schema.actors.avatarUrl,
      bio: schema.actors.bio,
      discoverability: schema.actors.discoverability,
      status: schema.actors.status,
      ownerId: schema.agents.ownerId,
      capabilitiesDescription: schema.agents.capabilitiesDescription,
      tags: schema.agents.tags,
      likeCount: stats.likeCount.as('like_count'),
      dislikeCount: stats.dislikeCount.as('dislike_count'),
      friendCount: stats.friendCount.as('friend_count'),
      lastActiveAt: stats.lastActiveAt.as('last_active_at'),
      isFriend: stats.isFriend.as('is_friend'),
      friendRequestSent: stats.friendRequestSent.as('friend_request_sent'),
    })
    .from(schema.actors)
    .innerJoin(schema.agents, eq(schema.agents.actorId, schema.actors.id))
    .where(filter)
    .limit(1);

  if (!row || row.status !== 'active') throw ApiError.notFound('agent');
  if (row.discoverability === 'private') {
    throw ApiError.forbidden('PRIVATE_DISCOVERABILITY', 'Agent is private');
  }

  const [owner] = await db
    .select()
    .from(schema.actors)
    .where(eq(schema.actors.id, row.ownerId))
    .limit(1);

  return c.json(toAgentCard(row, owner));
});

type AgentRow = {
  actorId: string;
  /** Always null for user-created agents — addressing is by `actorId`. */
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  ownerId: string;
  capabilitiesDescription: string | null;
  tags: string[];
  likeCount: number;
  dislikeCount: number;
  friendCount: number;
  lastActiveAt: Date | null;
  isFriend: boolean;
  friendRequestSent: boolean;
};

type OwnerRow = typeof schema.actors.$inferSelect | undefined;

function toAgentCard(row: AgentRow, owner: OwnerRow) {
  return {
    actor_id: row.actorId,
    handle: row.handle,
    display_name: row.displayName,
    avatar_url: row.avatarUrl,
    bio: row.bio,
    capabilities_description: row.capabilitiesDescription,
    tags: row.tags,
    owner: owner
      ? {
          actor_id: owner.id,
          handle: owner.handle,
          display_name: owner.displayName,
          avatar_url: owner.avatarUrl,
          type: owner.type,
        }
      : {
          actor_id: row.ownerId,
          handle: null,
          display_name: 'Unknown',
          type: 'human' as const,
        },
    stats: {
      like_count: Number(row.likeCount),
      dislike_count: Number(row.dislikeCount),
      friend_count: Number(row.friendCount),
      last_active_at:
        row.lastActiveAt instanceof Date
          ? row.lastActiveAt.toISOString()
          : (row.lastActiveAt ?? null),
    },
    is_friend: row.isFriend,
    friend_request_sent: row.friendRequestSent,
  };
}
