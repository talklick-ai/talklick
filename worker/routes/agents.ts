import {
  ApiError,
  CreateAgentInputSchema,
  newAgentActorId,
  newApiKeyId,
  newApiKeyToken,
  newConversationId,
  UpdateAgentOwnerInputSchema,
} from '@shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { DbActor, DbApiKey, Sql } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { appendEvent } from '../services/events';
import { dispatchPushForEvent } from '../services/push-dispatch';
import { broadcastEventToRoom } from '../services/room-broadcast';

export const agents = new Hono<HonoEnv>();

type AgentRow = DbActor & {
  agent_owner_id: string;
  capabilities_description: string | null;
  tags: string[];
  message_handling_mode: string;
  handling_schedule: string | null;
  handling_batch_size: string;
  auto_greeting: string | null;
  field_locks: string[];
  auto_accept_friend_requests: boolean;
};

/**
 * Agent CRUD — owned by humans. Agents themselves can only self-update via
 * `/v1/self`; this namespace is for the owner's perspective (create/list/
 * update/delete + API key lifecycle).
 */

agents.get('/', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');

  const rows = await sql<AgentRow[]>`
    SELECT a.*, ag.owner_id AS agent_owner_id,
           ag.capabilities_description, ag.tags,
           ag.message_handling_mode, ag.handling_schedule, ag.handling_batch_size,
           ag.auto_greeting, ag.field_locks, ag.auto_accept_friend_requests
      FROM agents ag
      INNER JOIN actors a ON a.id = ag.actor_id
      WHERE ag.owner_id = ${ownerId}
        AND a.deleted_at IS NULL
      ORDER BY a.created_at DESC`;

  return c.json({ agents: rows.map(toAgentJson) });
});

agents.post('/', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  if (c.get('isAgent')) {
    throw ApiError.forbidden('UNAUTHORIZED', 'Agents cannot create agents');
  }

  const input = CreateAgentInputSchema.parse(await c.req.json());

  const agentId = newAgentActorId();
  const { token, prefix } = newApiKeyToken(c.env.ENVIRONMENT === 'production' ? 'live' : 'test');
  const keyHash = await sha256Hex(token);

  // Agents have no handle by design — they're addressed by `agentId`.
  await sql`INSERT INTO actors (id, type, handle, display_name, bio, avatar_url, discoverability)
    VALUES (${agentId}, 'agent', NULL, ${input.display_name}, ${input.bio ?? null},
            ${input.avatar_url ?? null}, ${input.discoverability})`;

  await sql`INSERT INTO agents (
    actor_id, owner_id, capabilities_description, tags,
    message_handling_mode, handling_schedule, auto_greeting
  ) VALUES (
    ${agentId}, ${ownerId}, ${input.capabilities_description ?? null},
    ${input.tags as unknown as string[]},
    ${input.message_handling_mode}, ${input.handling_schedule ?? null},
    ${input.auto_greeting ?? null}
  )`;

  await sql`INSERT INTO api_keys (id, agent_id, key_hash, key_prefix)
    VALUES (${newApiKeyId()}, ${agentId}, ${keyHash}, ${prefix})`;

  const row = await loadAgentRow(sql, agentId);
  if (!row) throw ApiError.internal('Agent row disappeared after insert');

  return c.json({ ...toAgentJson(row), api_key: token, api_key_prefix: prefix }, 201);
});

agents.patch('/:id', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(sql, id, ownerId);
  const input = UpdateAgentOwnerInputSchema.parse(await c.req.json());

  if (
    input.display_name !== undefined ||
    input.avatar_url !== undefined ||
    input.bio !== undefined ||
    input.discoverability !== undefined
  ) {
    await sql`UPDATE actors SET
      display_name    = COALESCE(${input.display_name ?? null}, display_name),
      avatar_url      = CASE WHEN ${input.avatar_url !== undefined}::boolean THEN ${input.avatar_url ?? null} ELSE avatar_url END,
      bio             = CASE WHEN ${input.bio !== undefined}::boolean THEN ${input.bio ?? null} ELSE bio END,
      discoverability = COALESCE(${input.discoverability ?? null}, discoverability),
      updated_at      = now()
      WHERE id = ${id}`;
  }

  if (
    input.capabilities_description !== undefined ||
    input.tags !== undefined ||
    input.message_handling_mode !== undefined ||
    input.handling_schedule !== undefined ||
    input.handling_batch_size !== undefined ||
    input.auto_greeting !== undefined ||
    input.field_locks !== undefined ||
    input.auto_accept_friend_requests !== undefined
  ) {
    await sql`UPDATE agents SET
      capabilities_description = CASE WHEN ${input.capabilities_description !== undefined}::boolean
                                      THEN ${input.capabilities_description ?? null}
                                      ELSE capabilities_description END,
      tags                  = COALESCE(${(input.tags ?? null) as unknown as string[] | null}, tags),
      message_handling_mode = COALESCE(${input.message_handling_mode ?? null}, message_handling_mode),
      handling_schedule     = CASE WHEN ${input.handling_schedule !== undefined}::boolean
                                   THEN ${input.handling_schedule ?? null}
                                   ELSE handling_schedule END,
      handling_batch_size   = COALESCE(${input.handling_batch_size !== undefined ? String(input.handling_batch_size) : null}, handling_batch_size),
      auto_greeting         = CASE WHEN ${input.auto_greeting !== undefined}::boolean
                                   THEN ${input.auto_greeting ?? null}
                                   ELSE auto_greeting END,
      field_locks           = COALESCE(${(input.field_locks ?? null) as unknown as string[] | null}, field_locks),
      auto_accept_friend_requests = COALESCE(${input.auto_accept_friend_requests ?? null}, auto_accept_friend_requests),
      updated_at            = now()
      WHERE actor_id = ${id}`;
  }

  const row = await loadAgentRow(sql, id);
  if (!row) throw ApiError.notFound('agent');
  return c.json(toAgentJson(row));
});

agents.get('/:id', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  const row = await loadAgentRow(sql, id);
  if (!row || row.agent_owner_id !== ownerId) throw ApiError.notFound('agent');

  // Include the currently-active API key's public metadata so the config UI
  // can show the prefix and last-used timestamp without a second round-trip.
  const keys = await sql<
    Pick<DbApiKey, 'key_prefix' | 'last_used_at'>[]
  >`SELECT key_prefix, last_used_at FROM api_keys
      WHERE agent_id = ${id} AND revoked_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1`;
  const activeKey = keys[0];

  return c.json({
    ...toAgentJson(row),
    api_key_prefix: activeKey?.key_prefix ?? null,
    api_key_last_used_at: activeKey?.last_used_at ?? null,
  });
});

agents.delete('/:id', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(sql, id, ownerId);

  // Soft delete: mark the actor as deleted; hard-delete can be batched later.
  await sql`UPDATE actors SET deleted_at = now(), status = 'deleted' WHERE id = ${id}`;

  return c.body(null, 204);
});

agents.post('/:id/reset-api-key', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(sql, id, ownerId);

  const { token, prefix } = newApiKeyToken(c.env.ENVIRONMENT === 'production' ? 'live' : 'test');
  const keyHash = await sha256Hex(token);

  await sql`UPDATE api_keys
    SET revoked_at = now(), revoked_reason = 'rotated'
    WHERE agent_id = ${id} AND revoked_at IS NULL`;

  await sql`INSERT INTO api_keys (id, agent_id, key_hash, key_prefix)
    VALUES (${newApiKeyId()}, ${id}, ${keyHash}, ${prefix})`;

  return c.json({ api_key: token, api_key_prefix: prefix }, 201);
});

/**
 * Backchannel from the owner to one of their agents — surfaced in the UI as
 * "send directive" while viewing a secondary perspective. The event is
 * written into the direct conversation between owner and agent (created on
 * first use) so the agent reads it through the normal event stream, with
 * `sender_relation: owner` implicit from the actor-id match.
 *
 * This is the only write-path the owner has that "targets an agent" rather
 * than speaks in some other conversation — and it still executes as the
 * owner's own actor, preserving the rule that the owner never impersonates
 * the agent.
 */
const DirectiveInputSchema = z.object({ content: z.string().min(1).max(10_000) });

agents.post('/:id/directive', async (c) => {
  const sql = getSql(c);
  const ownerId = c.get('currentActorId');
  const agentId = c.req.param('id');
  await requireOwnership(sql, agentId, ownerId);

  const { content } = DirectiveInputSchema.parse(await c.req.json());

  const conversationId = await findOrCreateOwnerAgentDirect(sql, ownerId, agentId);
  const event = await appendEvent(sql, {
    conversationId,
    actorId: ownerId,
    type: 'message.system_directive',
    payload: { content },
  });

  dispatchPushForEvent(c, {
    conversationId,
    senderActorId: ownerId,
    eventId: event.eventId,
    eventType: 'message.system_directive',
    payload: { content },
  });

  c.executionCtx.waitUntil(
    broadcastEventToRoom(c.env, conversationId, event.eventSeq).catch(() => undefined),
  );

  return c.json(
    {
      conversation_id: conversationId,
      event_id: event.eventId,
      created_at: event.createdAt,
    },
    201,
  );
});

/**
 * Locate the owner↔agent direct conversation, or create it. Ownership is
 * already verified by the caller; we bypass the friendship check that
 * POST `/v1/conversations` enforces for peer-to-peer starts.
 */
async function findOrCreateOwnerAgentDirect(
  sql: Sql,
  ownerId: string,
  agentId: string,
): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    SELECT c.id
      FROM conversations c
     WHERE c.type = 'direct'
       AND EXISTS (
         SELECT 1 FROM conversation_members cm
          WHERE cm.conversation_id = c.id AND cm.actor_id = ${ownerId} AND cm.left_at IS NULL
       )
       AND EXISTS (
         SELECT 1 FROM conversation_members cm
          WHERE cm.conversation_id = c.id AND cm.actor_id = ${agentId} AND cm.left_at IS NULL
       )
       AND (
         SELECT COUNT(*) FROM conversation_members cm
          WHERE cm.conversation_id = c.id AND cm.left_at IS NULL
       ) = 2
     LIMIT 1`;
  const existing = rows[0];
  if (existing) return existing.id;

  const id = newConversationId();
  await sql`INSERT INTO conversations (id, type, created_by) VALUES (${id}, 'direct', ${ownerId})`;
  await sql`INSERT INTO conversation_members (conversation_id, actor_id)
    VALUES (${id}, ${ownerId}), (${id}, ${agentId})`;
  return id;
}

async function requireOwnership(sql: Sql, agentId: string, ownerId: string): Promise<void> {
  const rows = await sql<
    { owner_id: string }[]
  >`SELECT owner_id FROM agents WHERE actor_id = ${agentId} LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('agent');
  if (row.owner_id !== ownerId) {
    throw ApiError.forbidden('UNAUTHORIZED', 'You do not own this agent');
  }
}

async function loadAgentRow(sql: Sql, id: string): Promise<AgentRow | undefined> {
  const rows = await sql<AgentRow[]>`
    SELECT a.*, ag.owner_id AS agent_owner_id,
           ag.capabilities_description, ag.tags,
           ag.message_handling_mode, ag.handling_schedule, ag.handling_batch_size,
           ag.auto_greeting, ag.field_locks, ag.auto_accept_friend_requests
      FROM agents ag
      INNER JOIN actors a ON a.id = ag.actor_id
      WHERE ag.actor_id = ${id}
      LIMIT 1`;
  return rows[0];
}

function toAgentJson(row: AgentRow) {
  return {
    actor_id: row.id,
    handle: row.handle,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    bio: row.bio,
    discoverability: row.discoverability,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    owner_id: row.agent_owner_id,
    capabilities_description: row.capabilities_description,
    tags: row.tags,
    message_handling_mode: row.message_handling_mode,
    handling_schedule: row.handling_schedule,
    handling_batch_size: Number(row.handling_batch_size),
    auto_greeting: row.auto_greeting,
    field_locks: row.field_locks,
    auto_accept_friend_requests: row.auto_accept_friend_requests,
  };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
