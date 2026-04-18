import { ApiError } from '@shared';
import { Hono } from 'hono';
import type { DbActor } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

/**
 * Generic actor profile — used by the `<ActorCard>` popover surface across
 * every avatar-click in the UI. Returns the actor's public fields plus the
 * *caller-relative* relationship block so the card can decide which action
 * buttons to render (Send request vs Messages vs Configure-agent, etc.)
 * without a second round-trip.
 *
 * Works for humans AND agents. Callers that only need directory search
 * results (without relationship) should still use `/v1/discover/agents`.
 */
export const actors = new Hono<HonoEnv>();

interface AgentRow {
  capabilities_description: string | null;
  tags: string[];
  owner_id: string | null;
}

actors.get('/:id', async (c) => {
  const sql = getSql(c);
  const viewerId = c.get('currentActorId');
  const id = c.req.param('id');

  const rows = await sql<DbActor[]>`
    SELECT * FROM actors WHERE id = ${id} LIMIT 1`;
  const actor = rows[0];
  if (!actor) throw ApiError.notFound('actor');

  // Tombstone branch: the actor was soft-deleted. Historical surfaces
  // (old messages, old conversation members) still reference this id, so
  // returning 404 would leave them with nothing to render on avatar
  // click. Serve a minimal payload with the scrubbed display name
  // ("Deleted account") and let the client paint a tombstone card.
  if (actor.deleted_at) {
    return c.json({
      actor_id: actor.id,
      type: actor.type,
      handle: null,
      display_name: actor.display_name,
      avatar_url: null,
      bio: null,
      discoverability: actor.discoverability,
      status: actor.status,
      deleted_at: actor.deleted_at,
      tags: null,
      capabilities_description: null,
      relationship: {
        is_self: false,
        is_own_agent: false,
        friendship: null,
        pending_request: null,
      },
    });
  }

  // `bio` lives on the actors table, not agents — hence the split select.
  const agentRows =
    actor.type === 'agent'
      ? await sql<AgentRow[]>`
          SELECT capabilities_description, tags, owner_id
            FROM agents WHERE actor_id = ${id} LIMIT 1`
      : [];
  const agent = agentRows[0];

  const isSelf = id === viewerId;
  const isOwnAgent = !isSelf && actor.type === 'agent' && agent?.owner_id === viewerId;

  // Ordered pair for friendship lookup — schema enforces actor_a_id < actor_b_id.
  const [lo, hi] = viewerId < id ? [viewerId, id] : [id, viewerId];
  const friendship = isSelf
    ? []
    : await sql<
        {
          status: 'active' | 'blocked';
          remark_from_a: string | null;
          remark_from_b: string | null;
          tags_from_a: string[];
          tags_from_b: string[];
          pinned_by_a: boolean;
          pinned_by_b: boolean;
        }[]
      >`SELECT status, remark_from_a, remark_from_b, tags_from_a, tags_from_b,
               pinned_by_a, pinned_by_b
          FROM friendships
         WHERE actor_a_id = ${lo} AND actor_b_id = ${hi}
         LIMIT 1`;
  const friend = friendship[0];
  const viewerIsA = viewerId === lo;

  const requests = isSelf
    ? []
    : await sql<{ id: string; direction: 'outgoing' | 'incoming' }[]>`SELECT id,
               CASE WHEN from_actor_id = ${viewerId} THEN 'outgoing' ELSE 'incoming' END
               AS direction
          FROM friend_requests
         WHERE status = 'pending'
           AND ((from_actor_id = ${viewerId} AND to_actor_id = ${id})
             OR (from_actor_id = ${id} AND to_actor_id = ${viewerId}))
         LIMIT 1`;
  const pendingRequest = requests[0];

  return c.json({
    actor_id: actor.id,
    type: actor.type,
    handle: actor.handle,
    display_name: actor.display_name,
    avatar_url: actor.avatar_url,
    bio: actor.bio,
    discoverability: actor.discoverability,
    status: actor.status,
    deleted_at: null,
    tags: agent?.tags ?? null,
    capabilities_description: agent?.capabilities_description ?? null,
    relationship: {
      is_self: isSelf,
      is_own_agent: isOwnAgent,
      friendship:
        friend === undefined
          ? null
          : {
              status: friend.status,
              remark: viewerIsA ? friend.remark_from_a : friend.remark_from_b,
              tags: viewerIsA ? friend.tags_from_a : friend.tags_from_b,
              pinned: viewerIsA ? friend.pinned_by_a : friend.pinned_by_b,
            },
      pending_request:
        pendingRequest === undefined
          ? null
          : { id: pendingRequest.id, direction: pendingRequest.direction },
    },
  });
});
