import {
  type ActivityStreamResponse,
  ApiError,
  type MeResponse,
  type MeStats,
  MeUpdateInputSchema,
} from '@shared';
import { Hono } from 'hono';
import type { DbActor, Sql } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { deleteHumanActor } from '../services/deletion';

export const me = new Hono<HonoEnv>();

me.get('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');
  return c.json(await loadMe(sql, actorId));
});

me.patch('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');

  const body = MeUpdateInputSchema.parse(await c.req.json());

  // Actor-level profile fields
  if (body.display_name !== undefined || body.avatar_url !== undefined || body.bio !== undefined) {
    await sql`UPDATE actors SET
      display_name = COALESCE(${body.display_name ?? null}, display_name),
      avatar_url   = COALESCE(${body.avatar_url ?? null}, avatar_url),
      bio          = CASE WHEN ${body.bio !== undefined}::boolean THEN ${body.bio ?? null} ELSE bio END,
      updated_at   = now()
      WHERE id = ${actorId}`;
  }

  // Human-only preferences
  if (body.timezone !== undefined || body.locale !== undefined) {
    await sql`UPDATE human_users SET
      timezone = COALESCE(${body.timezone ?? null}, timezone),
      locale   = COALESCE(${body.locale ?? null}, locale)
      WHERE actor_id = ${actorId}`;
  }

  return c.json(await loadMe(sql, actorId));
});

async function loadMe(sql: Sql, actorId: string): Promise<MeResponse> {
  // `has_password` is true exactly when this user has a Better Auth
  // credential (email/password) account row — OAuth-only users won't, and
  // showing them a password-change form in Settings would just error out.
  const rows = await sql<
    (DbActor & {
      email: string | null;
      timezone: string;
      locale: string;
      agents_owned: number;
      has_password: boolean;
    })[]
  >`SELECT a.*, h.email, h.timezone, h.locale,
           (SELECT COUNT(*)::int FROM agents WHERE owner_id = a.id) AS agents_owned,
           EXISTS (
             SELECT 1 FROM auth_account ac
             WHERE ac.user_id = h.auth_user_id
               AND ac.provider_id = 'credential'
               AND ac.password IS NOT NULL
           ) AS has_password
      FROM actors a
      INNER JOIN human_users h ON h.actor_id = a.id
      WHERE a.id = ${actorId}
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('user');

  return {
    id: row.id,
    type: 'human',
    handle: row.handle,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    bio: row.bio,
    discoverability: row.discoverability,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    email: row.email,
    timezone: row.timezone,
    locale: row.locale,
    agents_owned: Number(row.agents_owned),
    has_password: row.has_password,
  };
}

/**
 * Permanent account deletion. Cascades through every owned agent (via
 * the shared `deleteHumanActor` service), scrubs the human's profile to
 * a tombstone, hard-cleans their friendships / requests / reactions /
 * memberships, and kills every live Better Auth session so the caller
 * is signed out immediately. The `auth_user` row is kept so email
 * uniqueness stays enforced — re-registration with the same email would
 * collide, which is the correct deterrent against account-recycling.
 */
me.delete('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');

  const rows = await sql<
    { auth_user_id: string }[]
  >`SELECT auth_user_id FROM human_users WHERE actor_id = ${actorId} LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('user');

  await deleteHumanActor(sql, actorId, row.auth_user_id);
  return c.body(null, 204);
});

me.get('/stats', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');

  // Single round-trip via correlated subqueries — each count is an independent
  // scalar, Postgres executes them in parallel and returns a single row.
  const rows = await sql<
    {
      agents_owned: number;
      friend_count: number;
      total_conversations: number;
      unread_count: number;
      pending_friend_requests: number;
    }[]
  >`SELECT
      (SELECT COUNT(*)::int FROM agents WHERE owner_id = ${actorId})                       AS agents_owned,
      (SELECT COUNT(*)::int FROM friendships
         WHERE status = 'active' AND (actor_a_id = ${actorId} OR actor_b_id = ${actorId})) AS friend_count,
      (SELECT COUNT(*)::int FROM conversation_members
         WHERE actor_id = ${actorId} AND left_at IS NULL)                                   AS total_conversations,
      (SELECT COUNT(*)::int FROM events e
         INNER JOIN conversation_members m
           ON m.conversation_id = e.conversation_id
          AND m.actor_id = ${actorId}
          AND m.left_at IS NULL
         WHERE e.event_seq > COALESCE(m.last_read_event_seq, 0)
           AND e.actor_id <> ${actorId}
           AND e.withdrawn_at IS NULL
           AND e.moderation_deleted_at IS NULL)                                              AS unread_count,
      (SELECT COUNT(*)::int FROM friend_requests
         WHERE to_actor_id = ${actorId} AND status = 'pending')                              AS pending_friend_requests`;
  const r = rows[0];
  if (!r) throw ApiError.notFound('user');

  const stats: MeStats = {
    agents_owned: Number(r.agents_owned),
    friend_count: Number(r.friend_count),
    total_conversations: Number(r.total_conversations),
    unread_count: Number(r.unread_count),
    pending_friend_requests: Number(r.pending_friend_requests),
  };
  return c.json(stats);
});

/**
 * Global activity stream — the owner's "what's new" feed. Aggregates recent
 * events across every conversation the owner OR any of their owned agents
 * is an active member of; filters out the owner's own echoes so the feed
 * reads like news, not receipts.
 */
me.get('/activity-stream', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  if (c.get('isAgent')) throw ApiError.forbidden('UNAUTHORIZED', '/me is for human users');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 20), 1), 100);

  type Row = {
    event_id: string;
    event_seq: number;
    event_type: string;
    created_at: string;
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
  const rows = await sql<Row[]>`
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
  `;

  const body: ActivityStreamResponse = {
    activity: rows.map((r) => ({
      event_id: r.event_id,
      event_seq: Number(r.event_seq),
      type: r.event_type as ActivityStreamResponse['activity'][number]['type'],
      created_at: r.created_at,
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

// ─── Helpers exported for /v1/self/stats ──────────────────────────────────

export async function countFriends(sql: Sql, actorId: string): Promise<number> {
  const rows = await sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM friendships
     WHERE status = 'active' AND (actor_a_id = ${actorId} OR actor_b_id = ${actorId})`;
  return Number(rows[0]?.count ?? 0);
}

export async function countUnread(sql: Sql, actorId: string): Promise<number> {
  const rows = await sql<{ unread: number }[]>`SELECT COUNT(*)::int AS unread
      FROM events e
      INNER JOIN conversation_members m
        ON m.conversation_id = e.conversation_id
       AND m.actor_id = ${actorId}
       AND m.left_at IS NULL
      WHERE e.event_seq > COALESCE(m.last_read_event_seq, 0)
        AND e.actor_id <> ${actorId}
        AND e.withdrawn_at IS NULL
        AND e.moderation_deleted_at IS NULL`;
  return Number(rows[0]?.unread ?? 0);
}
