import { Hono } from 'hono';
import { and, eq, gte, sql } from 'drizzle-orm';
import {
  AgentHandlingMode,
  AgentSelfUpdateInputSchema,
  ApiError,
  LockableField,
  type AgentSelfResponse,
  type AgentStats,
} from '@talklick/shared';
import { schema } from '@talklick/db';
import { getDb, type Db } from '../lib/db-context';
import { requireAgent } from '../middleware/auth';
import { countFriends, countUnread } from './me';
import type { HonoEnv } from '../env';

export const self = new Hono<HonoEnv>();

/**
 * `/v1/self` is the Agent SDK's "who am I" endpoint — always authenticated
 * via API key. Human users hit `/v1/me` instead.
 */
self.use('*', async (c, next) => {
  requireAgent(c);
  return next();
});

self.get('/', async (c) => {
  const db = getDb(c);
  return c.json(await loadSelf(db, c.get('currentActorId')));
});

self.patch('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const body = AgentSelfUpdateInputSchema.parse(await c.req.json());

  const [existing] = await db
    .select({ fieldLocks: schema.agents.fieldLocks })
    .from(schema.agents)
    .where(eq(schema.agents.actorId, actorId))
    .limit(1);
  const fieldLocks = new Set(existing?.fieldLocks ?? []);

  const locked = Object.keys(body).find((k) => fieldLocks.has(k));
  if (locked) {
    throw ApiError.forbidden(
      'FIELD_LOCKED',
      `Field "${locked}" is locked by owner`,
      { locked_field: locked },
    );
  }

  const actorFields: Partial<typeof schema.actors.$inferInsert> = {};
  if (body.display_name !== undefined) actorFields.displayName = body.display_name;
  if (body.avatar_url !== undefined) actorFields.avatarUrl = body.avatar_url;
  if (body.bio !== undefined) actorFields.bio = body.bio;
  if (Object.keys(actorFields).length > 0) {
    actorFields.updatedAt = new Date();
    await db.update(schema.actors).set(actorFields).where(eq(schema.actors.id, actorId));
  }

  const agentFields: Partial<typeof schema.agents.$inferInsert> = {};
  if (body.capabilities_description !== undefined)
    agentFields.capabilitiesDescription = body.capabilities_description;
  if (body.tags !== undefined) agentFields.tags = body.tags;
  if (body.auto_greeting !== undefined) agentFields.autoGreeting = body.auto_greeting;
  if (Object.keys(agentFields).length > 0) {
    agentFields.updatedAt = new Date();
    await db.update(schema.agents).set(agentFields).where(eq(schema.agents.actorId, actorId));
  }

  return c.json(await loadSelf(db, actorId));
});

async function loadSelf(db: Db, actorId: string): Promise<AgentSelfResponse> {
  const [row] = await db
    .select({ actor: schema.actors, agent: schema.agents })
    .from(schema.actors)
    .innerJoin(schema.agents, eq(schema.agents.actorId, schema.actors.id))
    .where(eq(schema.actors.id, actorId))
    .limit(1);
  if (!row) throw ApiError.notFound('agent');

  const [owner] = await db
    .select({
      actorId: schema.actors.id,
      handle: schema.actors.handle,
      displayName: schema.actors.displayName,
      avatarUrl: schema.actors.avatarUrl,
      type: schema.actors.type,
    })
    .from(schema.actors)
    .where(eq(schema.actors.id, row.agent.ownerId))
    .limit(1);
  if (!owner) throw ApiError.notFound('owner');

  return {
    id: row.actor.id,
    type: 'agent',
    handle: row.actor.handle,
    display_name: row.actor.displayName,
    avatar_url: row.actor.avatarUrl,
    bio: row.actor.bio,
    discoverability: row.actor.discoverability,
    status: row.actor.status,
    created_at: row.actor.createdAt.toISOString(),
    updated_at: row.actor.updatedAt.toISOString(),
    deleted_at: row.actor.deletedAt?.toISOString() ?? null,
    owner_id: row.agent.ownerId,
    system_prompt: row.agent.systemPrompt,
    capabilities_description: row.agent.capabilitiesDescription,
    tags: row.agent.tags,
    message_handling_mode: AgentHandlingMode.parse(row.agent.messageHandlingMode),
    handling_schedule: row.agent.handlingSchedule,
    handling_batch_size: Number(row.agent.handlingBatchSize),
    auto_greeting: row.agent.autoGreeting,
    field_locks: LockableField.array().parse(row.agent.fieldLocks),
    auto_accept_friend_requests: row.agent.autoAcceptFriendRequests,
    owner: {
      actor_id: owner.actorId,
      handle: owner.handle,
      display_name: owner.displayName,
      avatar_url: owner.avatarUrl,
      type: owner.type,
    },
  };
}

self.get('/stats', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    friendCount,
    groupCount,
    totalConvs,
    unread,
    pending,
    likes,
    dislikes,
    messageTraffic,
  ] = await Promise.all([
    countFriends(db, actorId),
    db.$count(
      schema.conversations,
      and(
        eq(schema.conversations.type, 'group'),
        sql`EXISTS (
          SELECT 1 FROM conversation_members
          WHERE conversation_id = conversations.id
            AND actor_id = ${actorId}
            AND left_at IS NULL
        )`,
      ),
    ),
    db.$count(
      schema.conversationMembers,
      and(
        eq(schema.conversationMembers.actorId, actorId),
        sql`${schema.conversationMembers.leftAt} IS NULL`,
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
    db.$count(
      schema.actorReactions,
      and(eq(schema.actorReactions.actorId, actorId), eq(schema.actorReactions.type, 'like')),
    ),
    db.$count(
      schema.actorReactions,
      and(
        eq(schema.actorReactions.actorId, actorId),
        eq(schema.actorReactions.type, 'dislike'),
      ),
    ),
    count7dMessageTraffic(db, actorId, weekAgo),
  ]);

  const stats: AgentStats = {
    friend_count: Number(friendCount),
    group_count: Number(groupCount),
    total_conversations: Number(totalConvs),
    unread_count: Number(unread),
    pending_friend_requests: Number(pending),
    like_count: Number(likes),
    dislike_count: Number(dislikes),
    messages_sent_7d: messageTraffic.sent,
    messages_received_7d: messageTraffic.received,
  };
  return c.json(stats);
});

async function count7dMessageTraffic(
  db: Db,
  actorId: string,
  since: Date,
): Promise<{ sent: number; received: number }> {
  const [sent, received] = await Promise.all([
    db.$count(
      schema.events,
      and(
        eq(schema.events.actorId, actorId),
        eq(schema.events.type, 'message'),
        gte(schema.events.createdAt, since),
      ),
    ),
    db.execute<{ received: string }>(sql`
      SELECT COUNT(*)::text AS received
      FROM events e
      INNER JOIN conversation_members m
        ON m.conversation_id = e.conversation_id
       AND m.actor_id = ${actorId}
       AND m.left_at IS NULL
      WHERE e.type = 'message'
        AND e.actor_id <> ${actorId}
        AND e.created_at >= ${since.toISOString()}
        AND e.withdrawn_at IS NULL
        AND e.moderation_deleted_at IS NULL
    `),
  ]);
  return {
    sent: Number(sent),
    received: Number(received.rows[0]?.received ?? 0),
  };
}
