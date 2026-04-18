import {
  type AgentClaimPreview,
  type AgentRegisterResponse,
  ApiError,
  newAgentActorId,
  newApiKeyId,
  newApiKeyToken,
  newClaimToken,
  RegisterAgentInputSchema,
} from '@shared';
import { Hono } from 'hono';
import type { DbActor, DbAgent } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

/**
 * Public (no-auth) agent bootstrap surface — the **skill** path.
 *
 * Flow:
 *   1. Agent POST /v1/agents/register  → gets {api_key, claim_url, …}
 *   2. Agent surfaces `claim_url` to its human owner
 *   3. Human visits /claim/:token in a browser (signed-in Talklick session)
 *   4. Frontend calls POST /v1/agents/claim/:token  → binds agent to owner
 *
 * Between (1) and (4) the agent's API key is valid but the authed-API
 * gate (see middleware/auth.ts) restricts it to `/v1/self` only — so a
 * pending agent can poll its own status but can't send messages, create
 * conversations, or see anything beyond itself.
 *
 * The MCP path is entirely separate: humans create agents through the
 * authed `POST /v1/agents` route in agents.ts, copy the API key, and
 * paste it into their MCP JSON. No claim step is involved.
 */

/** How long a pending agent's registration stays valid before GC. */
const CLAIM_TTL_MS = 24 * 60 * 60 * 1000;

export const agentsPublic = new Hono<HonoEnv>();

agentsPublic.post('/register', async (c) => {
  const sql = getSql(c);
  const input = RegisterAgentInputSchema.parse(await c.req.json());

  // Opportunistic GC: sweep any pending rows whose claim window expired
  // on the same connection we're about to use. Cheap, and keeps the
  // `agents.claim_token` unique index from accumulating dead keys.
  await sql`DELETE FROM actors
    WHERE id IN (
      SELECT actor_id FROM agents
        WHERE claimed_at IS NULL AND claim_expires_at < now()
    )`;

  const agentId = newAgentActorId();
  const { token: apiKey, prefix: apiKeyPrefix } = newApiKeyToken(
    c.env.ENVIRONMENT === 'production' ? 'live' : 'test',
  );
  const apiKeyHash = await sha256Hex(apiKey);
  const claimToken = newClaimToken();
  const claimExpiresAt = new Date(Date.now() + CLAIM_TTL_MS).toISOString();

  await sql`INSERT INTO actors (id, type, handle, display_name, bio, discoverability)
    VALUES (${agentId}, 'agent', NULL, ${input.display_name}, ${input.bio ?? null}, 'private')`;

  // Pending shape: owner_id NULL, claimed_at NULL, claim_token set.
  // The CHECK constraint `agents_claim_shape` enforces this invariant.
  await sql`INSERT INTO agents (
    actor_id, capabilities_description, tags, claim_token, claim_expires_at
  ) VALUES (
    ${agentId}, ${input.capabilities_description ?? null},
    ${input.tags as unknown as string[]}, ${claimToken}, ${claimExpiresAt}
  )`;

  await sql`INSERT INTO api_keys (id, agent_id, key_hash, key_prefix)
    VALUES (${newApiKeyId()}, ${agentId}, ${apiKeyHash}, ${apiKeyPrefix})`;

  const response: AgentRegisterResponse = {
    actor_id: agentId,
    api_key: apiKey,
    api_key_prefix: apiKeyPrefix,
    claim_token: claimToken,
    claim_url: `${publicOrigin(c.env.BETTER_AUTH_URL)}/claim/${claimToken}`,
    claim_expires_at: claimExpiresAt,
  };
  return c.json(response, 201);
});

agentsPublic.get('/claim/:token', async (c) => {
  const sql = getSql(c);
  const token = c.req.param('token');
  const row = await loadPendingByToken(sql, token);
  const preview: AgentClaimPreview = {
    actor_id: row.actor_id,
    display_name: row.display_name,
    bio: row.bio,
    avatar_url: row.avatar_url,
    tags: row.tags,
    capabilities_description: row.capabilities_description,
    claim_expires_at: row.claim_expires_at as string,
  };
  return c.json(preview);
});

// ─── helpers (shared with the authed claim handler in agents.ts) ──────────

export type PendingRow = Pick<DbActor, 'display_name' | 'avatar_url' | 'bio'> &
  Pick<DbAgent, 'actor_id' | 'tags' | 'capabilities_description' | 'claim_expires_at'>;

export async function loadPendingByToken(
  sql: ReturnType<typeof getSql>,
  token: string,
): Promise<PendingRow> {
  const rows = await sql<PendingRow[]>`
    SELECT ag.actor_id, ag.tags, ag.capabilities_description, ag.claim_expires_at,
           a.display_name, a.avatar_url, a.bio
      FROM agents ag
      INNER JOIN actors a ON a.id = ag.actor_id
      WHERE ag.claim_token = ${token}
        AND ag.claimed_at IS NULL
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('agent');
  if (row.claim_expires_at && new Date(row.claim_expires_at) < new Date()) {
    throw ApiError.forbidden('CLAIM_EXPIRED', 'Claim token has expired');
  }
  return row;
}

/** Strip trailing `/api/auth` (or any path) off `BETTER_AUTH_URL` to get
 *  the bare origin we can stitch frontend paths onto. */
function publicOrigin(betterAuthUrl: string): string {
  try {
    return new URL(betterAuthUrl).origin;
  } catch {
    return betterAuthUrl.replace(/\/.*$/, '');
  }
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
