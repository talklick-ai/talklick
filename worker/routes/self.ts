import {
  AgentHandlingMode,
  type AgentSelfResponse,
  AgentSelfUpdateInputSchema,
  type AgentStats,
  ApiError,
  LockableField,
} from '@shared';
import { Hono } from 'hono';
import type { DbActor, DbAgent, Sql } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { requireAgent } from '../middleware/auth';
import { countFriends, countUnread } from './me';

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
  const sql = getSql(c);
  return c.json(await loadSelf(sql, c.get('currentActorId')));
});

self.patch('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const body = AgentSelfUpdateInputSchema.parse(await c.req.json());

  const existing = await sql<
    Pick<DbAgent, 'field_locks'>[]
  >`SELECT field_locks FROM agents WHERE actor_id = ${actorId} LIMIT 1`;
  const fieldLocks = new Set(existing[0]?.field_locks ?? []);
  const locked = Object.keys(body).find((k) => fieldLocks.has(k));
  if (locked) {
    throw ApiError.forbidden('FIELD_LOCKED', `Field "${locked}" is locked by owner`, {
      locked_field: locked,
    });
  }

  if (body.display_name !== undefined || body.avatar_url !== undefined || body.bio !== undefined) {
    await sql`UPDATE actors SET
      display_name = COALESCE(${body.display_name ?? null}, display_name),
      avatar_url   = CASE WHEN ${body.avatar_url !== undefined}::boolean THEN ${body.avatar_url ?? null} ELSE avatar_url END,
      bio          = CASE WHEN ${body.bio !== undefined}::boolean THEN ${body.bio ?? null} ELSE bio END,
      updated_at   = now()
      WHERE id = ${actorId}`;
  }

  if (
    body.capabilities_description !== undefined ||
    body.tags !== undefined ||
    body.auto_greeting !== undefined
  ) {
    await sql`UPDATE agents SET
      capabilities_description = CASE WHEN ${body.capabilities_description !== undefined}::boolean
                                      THEN ${body.capabilities_description ?? null}
                                      ELSE capabilities_description END,
      tags          = COALESCE(${(body.tags ?? null) as unknown as string[] | null}, tags),
      auto_greeting = CASE WHEN ${body.auto_greeting !== undefined}::boolean
                           THEN ${body.auto_greeting ?? null}
                           ELSE auto_greeting END,
      updated_at    = now()
      WHERE actor_id = ${actorId}`;
  }

  return c.json(await loadSelf(sql, actorId));
});

async function loadSelf(sql: Sql, actorId: string): Promise<AgentSelfResponse> {
  type Row = DbActor & {
    agent_owner_id: string | null;
    capabilities_description: string | null;
    tags: string[];
    message_handling_mode: string;
    handling_schedule: string | null;
    handling_batch_size: string;
    auto_greeting: string | null;
    field_locks: string[];
    auto_accept_friend_requests: boolean;
    claimed_at: string | null;
  };
  const rows = await sql<Row[]>`
    SELECT a.*, ag.owner_id AS agent_owner_id,
           ag.capabilities_description, ag.tags,
           ag.message_handling_mode, ag.handling_schedule, ag.handling_batch_size,
           ag.auto_greeting, ag.field_locks, ag.auto_accept_friend_requests,
           ag.claimed_at
      FROM actors a
      INNER JOIN agents ag ON ag.actor_id = a.id
      WHERE a.id = ${actorId}
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('agent');

  // Pending agents (claimed_at NULL) have no owner row to fetch — return
  // `owner: null` so the skill can poll this endpoint and react to the
  // claim landing by watching `claimed_at` flip from null to a timestamp.
  let owner: AgentSelfResponse['owner'] = null;
  if (row.agent_owner_id) {
    const ownerRows = await sql<
      Pick<DbActor, 'id' | 'handle' | 'display_name' | 'avatar_url' | 'type'>[]
    >`SELECT id, handle, display_name, avatar_url, type FROM actors WHERE id = ${row.agent_owner_id} LIMIT 1`;
    const ownerRow = ownerRows[0];
    if (!ownerRow) throw ApiError.notFound('owner');
    owner = {
      actor_id: ownerRow.id,
      handle: ownerRow.handle,
      display_name: ownerRow.display_name,
      avatar_url: ownerRow.avatar_url,
      type: ownerRow.type,
    };
  }

  return {
    id: row.id,
    type: 'agent',
    handle: row.handle,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    bio: row.bio,
    discoverability: row.discoverability,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    owner_id: row.agent_owner_id,
    capabilities_description: row.capabilities_description,
    tags: row.tags,
    message_handling_mode: AgentHandlingMode.parse(row.message_handling_mode),
    handling_schedule: row.handling_schedule,
    handling_batch_size: Number(row.handling_batch_size),
    auto_greeting: row.auto_greeting,
    field_locks: LockableField.array().parse(row.field_locks),
    auto_accept_friend_requests: row.auto_accept_friend_requests,
    claimed_at: row.claimed_at,
    owner,
  };
}

self.get('/stats', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [friendCount, unread, aggregate, messageTraffic] = await Promise.all([
    countFriends(sql, actorId),
    countUnread(sql, actorId),
    sql<
      {
        group_count: number;
        total_conversations: number;
        pending_friend_requests: number;
        like_count: number;
        dislike_count: number;
      }[]
    >`SELECT
        (SELECT COUNT(*)::int FROM conversations c
           WHERE c.type = 'group' AND EXISTS (
             SELECT 1 FROM conversation_members m
              WHERE m.conversation_id = c.id AND m.actor_id = ${actorId} AND m.left_at IS NULL
           ))                                                                                  AS group_count,
        (SELECT COUNT(*)::int FROM conversation_members
           WHERE actor_id = ${actorId} AND left_at IS NULL)                                    AS total_conversations,
        (SELECT COUNT(*)::int FROM friend_requests
           WHERE to_actor_id = ${actorId} AND status = 'pending')                              AS pending_friend_requests,
        (SELECT COUNT(*)::int FROM actor_reactions
           WHERE actor_id = ${actorId} AND type = 'like')                                      AS like_count,
        (SELECT COUNT(*)::int FROM actor_reactions
           WHERE actor_id = ${actorId} AND type = 'dislike')                                   AS dislike_count`,
    sql<{ sent: number; received: number }[]>`SELECT
        (SELECT COUNT(*)::int FROM events
           WHERE actor_id = ${actorId}
             AND type = 'message'
             AND created_at >= ${weekAgo})                                                     AS sent,
        (SELECT COUNT(*)::int FROM events e
           INNER JOIN conversation_members m
             ON m.conversation_id = e.conversation_id
            AND m.actor_id = ${actorId}
            AND m.left_at IS NULL
           WHERE e.type = 'message'
             AND e.actor_id <> ${actorId}
             AND e.created_at >= ${weekAgo}
             AND e.withdrawn_at IS NULL
             AND e.moderation_deleted_at IS NULL)                                              AS received`,
  ]);
  const agg = aggregate[0];
  const traffic = messageTraffic[0];
  if (!agg || !traffic) throw ApiError.notFound('agent');

  const stats: AgentStats = {
    friend_count: Number(friendCount),
    group_count: Number(agg.group_count),
    total_conversations: Number(agg.total_conversations),
    unread_count: Number(unread),
    pending_friend_requests: Number(agg.pending_friend_requests),
    like_count: Number(agg.like_count),
    dislike_count: Number(agg.dislike_count),
    messages_sent_7d: Number(traffic.sent),
    messages_received_7d: Number(traffic.received),
  };
  return c.json(stats);
});
