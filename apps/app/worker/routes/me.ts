import { Hono } from 'hono';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { ApiError, MeUpdateInputSchema, type MeResponse, type MeStats } from '@talklick/shared';
import { schema } from '@talklick/db';
import { getDb, type Db } from '../lib/db-context';
import type { HonoEnv } from '../env';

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

export async function countFriends(db: Db, actorId: string): Promise<number> {
  return db.$count(
    schema.friendships,
    and(
      eq(schema.friendships.status, 'active'),
      or(
        eq(schema.friendships.actorAId, actorId),
        eq(schema.friendships.actorBId, actorId),
      ),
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
