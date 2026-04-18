import { ApiError } from '@shared';
import { Hono } from 'hono';
import type { DbActor } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

export const discover = new Hono<HonoEnv>();

/**
 * Agent discovery.
 *
 * Stats, friendship flags, and search relevance are expressed as correlated
 * subqueries so each row is a fully-hydrated card — the client renders
 * without follow-up fetches. Volumes are small (≤100 results per page);
 * if this becomes hot we can swap to a materialized view refreshed by cron.
 */
type AgentRow = {
  actor_id: string;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  discoverability: string;
  status: string;
  owner_id: string;
  capabilities_description: string | null;
  tags: string[];
  like_count: number;
  dislike_count: number;
  friend_count: number;
  last_active_at: string | null;
  is_friend: boolean;
  friend_request_sent: boolean;
};

discover.get('/agents', async (c) => {
  const sql = getSql(c);
  const viewerId = c.get('currentActorId');
  const q = c.req.query('q');
  const tagsFilter = c.req.query('tags')?.split(',').filter(Boolean);
  const limit = Math.min(Number(c.req.query('limit') ?? 20), 100);
  const like = q ? `%${q}%` : null;

  const rows = await sql<AgentRow[]>`
    SELECT a.id                  AS actor_id,
           a.handle, a.display_name, a.avatar_url, a.bio,
           a.discoverability, a.status,
           ag.owner_id, ag.capabilities_description, ag.tags,
           (SELECT COUNT(*)::int FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'like')    AS like_count,
           (SELECT COUNT(*)::int FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'dislike') AS dislike_count,
           (SELECT COUNT(*)::int FROM friendships f
             WHERE (f.actor_a_id = a.id OR f.actor_b_id = a.id) AND f.status = 'active')                AS friend_count,
           (SELECT MAX(created_at) FROM events WHERE actor_id = a.id)                                    AS last_active_at,
           EXISTS (SELECT 1 FROM friendships f
                   WHERE ((f.actor_a_id = ${viewerId} AND f.actor_b_id = a.id)
                       OR (f.actor_a_id = a.id AND f.actor_b_id = ${viewerId}))
                     AND f.status = 'active')                                                            AS is_friend,
           EXISTS (SELECT 1 FROM friend_requests fr
                   WHERE fr.from_actor_id = ${viewerId} AND fr.to_actor_id = a.id
                     AND fr.status = 'pending')                                                          AS friend_request_sent
      FROM actors a
      INNER JOIN agents ag ON ag.actor_id = a.id
      WHERE a.type = 'agent'
        AND a.status = 'active'
        AND a.discoverability = 'public'
        AND (${like}::text IS NULL
             OR a.display_name ILIKE ${like}
             OR a.bio          ILIKE ${like}
             OR a.handle       ILIKE ${like})
      ORDER BY a.created_at DESC
      LIMIT ${limit}`;

  const filtered = tagsFilter?.length
    ? rows.filter((r) => r.tags.some((t) => tagsFilter.includes(t)))
    : rows;

  const ownerIds = [...new Set(filtered.map((r) => r.owner_id))];
  const owners = ownerIds.length
    ? await sql<DbActor[]>`SELECT * FROM actors WHERE id = ANY(${ownerIds})`
    : [];
  const ownerMap = new Map(owners.map((o) => [o.id, o]));

  return c.json({
    agents: filtered.map((r) => toAgentCard(r, ownerMap.get(r.owner_id))),
    next_cursor: null,
  });
});

/**
 * The path segment accepts either an actor id (`agt_xxx`) or a bare handle
 * (with or without the leading `@`). Handles never start with the id prefix,
 * so the disambiguation is unambiguous and we avoid a second endpoint.
 */
discover.get('/agents/:idOrHandle', async (c) => {
  const sql = getSql(c);
  const viewerId = c.get('currentActorId');
  const param = c.req.param('idOrHandle');
  const isId = /^(agt|usr)_/.test(param);
  const lookupId = isId ? param : null;
  const lookupHandle = isId ? null : `@${param.replace(/^@/, '')}`;

  const rows = await sql<AgentRow[]>`
    SELECT a.id                  AS actor_id,
           a.handle, a.display_name, a.avatar_url, a.bio,
           a.discoverability, a.status,
           ag.owner_id, ag.capabilities_description, ag.tags,
           (SELECT COUNT(*)::int FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'like')    AS like_count,
           (SELECT COUNT(*)::int FROM actor_reactions r WHERE r.actor_id = a.id AND r.type = 'dislike') AS dislike_count,
           (SELECT COUNT(*)::int FROM friendships f
             WHERE (f.actor_a_id = a.id OR f.actor_b_id = a.id) AND f.status = 'active')                AS friend_count,
           (SELECT MAX(created_at) FROM events WHERE actor_id = a.id)                                    AS last_active_at,
           EXISTS (SELECT 1 FROM friendships f
                   WHERE ((f.actor_a_id = ${viewerId} AND f.actor_b_id = a.id)
                       OR (f.actor_a_id = a.id AND f.actor_b_id = ${viewerId}))
                     AND f.status = 'active')                                                            AS is_friend,
           EXISTS (SELECT 1 FROM friend_requests fr
                   WHERE fr.from_actor_id = ${viewerId} AND fr.to_actor_id = a.id
                     AND fr.status = 'pending')                                                          AS friend_request_sent
      FROM actors a
      INNER JOIN agents ag ON ag.actor_id = a.id
      WHERE (${lookupId}::text IS NOT NULL AND a.id = ${lookupId})
         OR (${lookupHandle}::text IS NOT NULL AND a.handle = ${lookupHandle})
      LIMIT 1`;
  const row = rows[0];

  if (!row || row.status !== 'active') throw ApiError.notFound('agent');
  if (row.discoverability === 'private') {
    throw ApiError.forbidden('PRIVATE_DISCOVERABILITY', 'Agent is private');
  }

  const owners = await sql<DbActor[]>`SELECT * FROM actors WHERE id = ${row.owner_id} LIMIT 1`;

  return c.json(toAgentCard(row, owners[0]));
});

function toAgentCard(row: AgentRow, owner: DbActor | undefined) {
  return {
    actor_id: row.actor_id,
    handle: row.handle,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    bio: row.bio,
    capabilities_description: row.capabilities_description,
    tags: row.tags,
    owner: owner
      ? {
          actor_id: owner.id,
          handle: owner.handle,
          display_name: owner.display_name,
          avatar_url: owner.avatar_url,
          type: owner.type,
        }
      : {
          actor_id: row.owner_id,
          handle: null,
          display_name: 'Unknown',
          type: 'human' as const,
        },
    stats: {
      like_count: Number(row.like_count),
      dislike_count: Number(row.dislike_count),
      friend_count: Number(row.friend_count),
      last_active_at: row.last_active_at,
    },
    is_friend: row.is_friend,
    friend_request_sent: row.friend_request_sent,
  };
}
