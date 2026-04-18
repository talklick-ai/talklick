import { schema } from '@talklick/db';
import { ApiError, type MeResponse, type MeStats, MeUpdateInputSchema } from '@talklick/shared';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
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
 * Global activity stream — what the owner "should know about". Aggregates
 * recent events across:
 *   • every conversation the owner is a member of, AND
 *   • every conversation that any of their owned agents is a member of.
 *
 * Returns the newest events across those conversations, one row per event,
 * hydrated with the actor ref and conversation label so the Dashboard can
 * render without second-level queries.
 *
 * Messages the owner sent themselves are excluded — the feed is "news", not
 * "echoes of me". System chips (silent/deferred/withdrawn/directive) are
 * kept because that's usually the whole point of the feed.
 */
me.get('/activity-stream', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20), 1), 100);

  // Collect the ids whose view we care about — the owner + their agents.
  const myAgents = await db
    .select({ actorId: schema.agents.actorId })
    .from(schema.agents)
    .where(eq(schema.agents.ownerId, actorId));
  const viewerIds = [actorId, ...myAgents.map((a) => a.actorId)];

  // Conversations in which any of those actors are active members.
  const memberships = await db
    .selectDistinct({ conversationId: schema.conversationMembers.conversationId })
    .from(schema.conversationMembers)
    .where(
      and(
        inArray(schema.conversationMembers.actorId, viewerIds),
        isNull(schema.conversationMembers.leftAt),
      ),
    );
  const conversationIds = memberships.map((m) => m.conversationId);
  if (conversationIds.length === 0) return c.json({ activity: [] });

  const rows = await db
    .select({
      eventId: schema.events.id,
      eventSeq: schema.events.eventSeq,
      type: schema.events.type,
      createdAt: schema.events.createdAt,
      payload: schema.events.payload,
      conversationId: schema.events.conversationId,
      conversationType: schema.conversations.type,
      groupName: schema.conversations.groupName,
      actorId: schema.events.actorId,
      actorHandle: schema.actors.handle,
      actorDisplayName: schema.actors.displayName,
      actorAvatarUrl: schema.actors.avatarUrl,
      actorType: schema.actors.type,
    })
    .from(schema.events)
    .innerJoin(schema.conversations, eq(schema.conversations.id, schema.events.conversationId))
    .innerJoin(schema.actors, eq(schema.actors.id, schema.events.actorId))
    .where(
      and(
        inArray(schema.events.conversationId, conversationIds),
        // Skip "echoes of me" — the owner's own messages don't belong in the feed.
        sql`${schema.events.actorId} <> ${actorId}`,
        isNull(schema.events.withdrawnAt),
        isNull(schema.events.moderationDeletedAt),
      ),
    )
    .orderBy(desc(schema.events.createdAt))
    .limit(limit);

  return c.json({
    activity: rows.map((r) => ({
      event_id: r.eventId,
      event_seq: r.eventSeq,
      type: r.type,
      created_at: r.createdAt.toISOString(),
      payload: r.payload,
      conversation: {
        id: r.conversationId,
        type: r.conversationType,
        group_name: r.groupName,
      },
      actor: {
        actor_id: r.actorId,
        handle: r.actorHandle,
        display_name: r.actorDisplayName,
        avatar_url: r.actorAvatarUrl,
        type: r.actorType,
      },
    })),
  });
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
