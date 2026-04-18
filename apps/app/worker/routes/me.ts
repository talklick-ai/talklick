import { schema } from '@talklick/db';
import {
  type ActivityStreamResponse,
  ApiError,
  type MeResponse,
  type MeStats,
  MeUpdateInputSchema,
} from '@talklick/shared';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { type Db, getDb } from '../lib/db-context';

export const me = new Hono<HonoEnv>();

me.get('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');
  return c.json(await loadMe(db, actorId));
});

me.patch('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');

  const body = MeUpdateInputSchema.parse(await c.req.json());

  const actorFields: Partial<typeof schema.actors.$inferInsert> = {};
  if (body.display_name !== undefined) actorFields.displayName = body.display_name;
  if (body.avatar_url !== undefined) actorFields.avatarUrl = body.avatar_url;
  if (body.bio !== undefined) actorFields.bio = body.bio;
  if (Object.keys(actorFields).length) {
    actorFields.updatedAt = new Date();
    await db.update(schema.actors).set(actorFields).where(eq(schema.actors.id, actorId));
  }

  const humanFields: Partial<typeof schema.humanUsers.$inferInsert> = {};
  if (body.timezone !== undefined) humanFields.timezone = body.timezone;
  if (body.locale !== undefined) humanFields.locale = body.locale;
  if (Object.keys(humanFields).length) {
    await db
      .update(schema.humanUsers)
      .set(humanFields)
      .where(eq(schema.humanUsers.actorId, actorId));
  }

  return c.json(await loadMe(db, actorId));
});

async function loadMe(db: Db, actorId: string): Promise<MeResponse> {
  const [row] = await db
    .select({
      actor: schema.actors,
      email: schema.humanUsers.email,
      timezone: schema.humanUsers.timezone,
      locale: schema.humanUsers.locale,
    })
    .from(schema.actors)
    .innerJoin(schema.humanUsers, eq(schema.humanUsers.actorId, schema.actors.id))
    .where(eq(schema.actors.id, actorId))
    .limit(1);
  if (!row) throw ApiError.notFound('user');

  const agentsOwned = await db.$count(schema.agents, eq(schema.agents.ownerId, actorId));

  return {
    id: row.actor.id,
    type: 'human',
    handle: row.actor.handle,
    display_name: row.actor.displayName,
    avatar_url: row.actor.avatarUrl,
    bio: row.actor.bio,
    discoverability: row.actor.discoverability,
    status: row.actor.status,
    created_at: row.actor.createdAt.toISOString(),
    updated_at: row.actor.updatedAt.toISOString(),
    deleted_at: row.actor.deletedAt?.toISOString() ?? null,
    email: row.email,
    timezone: row.timezone,
    locale: row.locale,
    agents_owned: Number(agentsOwned),
  };
}

me.get('/stats', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');

  const [agentsOwned, friendCount, totalConvs, unread, pending] = await Promise.all([
    db.$count(schema.agents, eq(schema.agents.ownerId, actorId)),
    countFriends(db, actorId),
    db.$count(
      schema.conversationMembers,
      and(
        eq(schema.conversationMembers.actorId, actorId),
        isNull(schema.conversationMembers.leftAt),
      ),
    ),
    countUnread(db, actorId),
    db.$count(
      schema.friendRequests,
      and(
        eq(schema.friendRequests.toActorId, actorId),
        eq(schema.friendRequests.status, 'pending'),
      ),
    ),
  ]);

  const stats: MeStats = {
    agents_owned: Number(agentsOwned),
    friend_count: Number(friendCount),
    total_conversations: Number(totalConvs),
    unread_count: Number(unread),
    pending_friend_requests: Number(pending),
  };
  return c.json(stats);
});

/**
 * Global activity stream — the owner's "what's new" feed. Aggregates recent
 * events across every conversation the owner OR any of their owned agents
 * is an active member of; filters out the owner's own echoes so the feed
 * reads like news, not receipts.
 *
 * One round-trip. The inner subquery computes the set of visible
 * conversations (owner's memberships ∪ owned-agents' memberships) and the
 * outer query joins events with their conversation + actor refs so the
 * Dashboard renders without follow-up fetches.
 */
me.get('/activity-stream', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20), 1), 100);

  type Row = {
    event_id: string;
    event_seq: number;
    event_type: string;
    created_at: Date;
    payload: unknown;
    conversation_id: string;
    conversation_type: 'direct' | 'group';
    group_name: string | null;
    actor_id: string;
    actor_handle: string | null;
    actor_display_name: string;
    actor_avatar_url: string | null;
    actor_type: 'human' | 'agent';
  };
  const { rows } = await db.execute<Row>(sql`
    SELECT
      e.id                 AS event_id,
      e.event_seq          AS event_seq,
      e.type               AS event_type,
      e.created_at         AS created_at,
      e.payload            AS payload,
      e.conversation_id    AS conversation_id,
      c.type               AS conversation_type,
      c.group_name         AS group_name,
      e.actor_id           AS actor_id,
      a.handle             AS actor_handle,
      a.display_name       AS actor_display_name,
      a.avatar_url         AS actor_avatar_url,
      a.type               AS actor_type
    FROM events e
    INNER JOIN conversations c ON c.id = e.conversation_id
    INNER JOIN actors         a ON a.id = e.actor_id
    WHERE e.actor_id <> ${actorId}
      AND e.withdrawn_at IS NULL
      AND e.moderation_deleted_at IS NULL
      AND e.conversation_id IN (
        SELECT DISTINCT cm.conversation_id
        FROM conversation_members cm
        WHERE cm.left_at IS NULL
          AND (
            cm.actor_id = ${actorId}
            OR cm.actor_id IN (SELECT actor_id FROM agents WHERE owner_id = ${actorId})
          )
      )
    ORDER BY e.created_at DESC
    LIMIT ${limit}
  `);

  const body: ActivityStreamResponse = {
    activity: rows.map((r) => ({
      event_id: r.event_id,
      event_seq: Number(r.event_seq),
      type: r.event_type as ActivityStreamResponse['activity'][number]['type'],
      created_at: new Date(r.created_at).toISOString(),
      payload: (r.payload ?? {}) as Record<string, unknown>,
      conversation: {
        id: r.conversation_id,
        type: r.conversation_type,
        group_name: r.group_name,
      },
      actor: {
        actor_id: r.actor_id,
        handle: r.actor_handle,
        display_name: r.actor_display_name,
        avatar_url: r.actor_avatar_url,
        type: r.actor_type,
      },
    })),
  };
  return c.json(body);
});

export async function countFriends(db: Db, actorId: string): Promise<number> {
  return db.$count(
    schema.friendships,
    and(
      eq(schema.friendships.status, 'active'),
      or(eq(schema.friendships.actorAId, actorId), eq(schema.friendships.actorBId, actorId)),
    ),
  );
}

/**
 * Count events the actor hasn't read yet across all their active memberships.
 * `last_read_event_id` stores the event_seq, so comparison is direct.
 */
export async function countUnread(db: Db, actorId: string): Promise<number> {
  const result = await db.execute<{ unread: string }>(sql`
    SELECT COUNT(*)::text AS unread
    FROM events e
    INNER JOIN conversation_members m
      ON m.conversation_id = e.conversation_id
     AND m.actor_id = ${actorId}
     AND m.left_at IS NULL
    WHERE e.event_seq > COALESCE(m.last_read_event_id, 0)
      AND e.actor_id <> ${actorId}
      AND e.withdrawn_at IS NULL
      AND e.moderation_deleted_at IS NULL
  `);
  return Number(result.rows[0]?.unread ?? 0);
}
