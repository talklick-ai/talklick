import { ApiError } from '@shared';
import type { Context, MiddlewareHandler } from 'hono';
import type { DbHumanUser } from '../db';
import type { HonoEnv } from '../env';
import { createAuth } from '../lib/auth';
import { type AuthResolved, authCacheGet, authCacheSet } from '../lib/auth-cache';
import { getSql } from '../lib/db-context';
import { updateRequestContext } from '../lib/request-context';

/**
 * Request authentication.
 *
 *   - Agents (SDK clients): `Authorization: Bearer tlk_*_<secret>` →
 *     hash → `api_keys` table → agent's `actors.id`.
 *   - Humans (web users): Better Auth session cookie. We call Better Auth's
 *     own session lookup (which already uses our KV secondary storage for
 *     fast hits), then map `auth_user.id` → our `human_users.actor_id`.
 *
 * Resolution is short-circuited by the shared L1 cache in `lib/auth-cache`
 * — the deletion service invalidates that cache on retirement, so this
 * module doesn't need to know about cascade operations.
 */

export const authMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const apiKey = c.req.header('Authorization')?.match(/^Bearer (tlk_.+)$/)?.[1] ?? null;
  // Cheap preflight: if there's no credential at all, skip DB/Better-Auth setup.
  if (!apiKey && !hasSessionCookie(c.req.header('Cookie'))) {
    throw ApiError.unauthorized();
  }

  const resolved = apiKey ? await resolveApiKey(c, apiKey) : await resolveHumanSession(c);
  c.set('currentActorId', resolved.actorId);
  c.set('isAgent', resolved.isAgent);
  c.set('isPendingAgent', resolved.isPendingAgent);
  updateRequestContext({ actor_id: resolved.actorId, is_agent: resolved.isAgent });
  return next();
};

function hasSessionCookie(cookieHeader: string | undefined): boolean {
  if (!cookieHeader) return false;
  return /(?:^|;\s*)(?:__Secure-)?(?:better-auth|neon-auth)\.session_token=/.test(cookieHeader);
}

async function resolveApiKey(c: Context<HonoEnv>, token: string): Promise<AuthResolved> {
  const cacheKey = `ak:${await sha256Hex(token)}`;
  const cached = authCacheGet(cacheKey);
  if (cached) return cached;

  const sql = getSql(c);
  const hashHex = cacheKey.slice(3);
  // Single join: API key validity + claim status. A pending-agent's key is
  // still valid (not revoked), but the API gate downstream scopes it to
  // `/v1/self` only. `claimed_at IS NULL` ⇢ pending.
  // The `actors.deleted_at IS NULL` join ensures a soft-deleted agent's
  // key stops resolving the moment the cascade touches it, even if the
  // caller retains a physical token string.
  const rows = await sql<{ agent_id: string; claimed_at: string | null }[]>`
    SELECT k.agent_id, ag.claimed_at
      FROM api_keys k
      INNER JOIN agents ag ON ag.actor_id = k.agent_id
      INNER JOIN actors ac ON ac.id = ag.actor_id AND ac.deleted_at IS NULL
      WHERE k.key_hash = ${hashHex} AND k.revoked_at IS NULL
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.unauthorized('Invalid API key');

  c.executionCtx.waitUntil(
    sql`UPDATE api_keys SET last_used_at = now() WHERE key_hash = ${hashHex}`.then(
      () => undefined,
      () => undefined,
    ),
  );

  const resolved: AuthResolved = {
    actorId: row.agent_id,
    isAgent: true,
    isPendingAgent: row.claimed_at === null,
  };
  authCacheSet(cacheKey, resolved);
  return resolved;
}

async function resolveHumanSession(c: Context<HonoEnv>): Promise<AuthResolved> {
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) throw ApiError.unauthorized();

  const cacheKey = `sess:${session.session.id}`;
  const cached = authCacheGet(cacheKey);
  if (cached) return cached;

  const sql = getSql(c);
  // Deleted-account gate: the `actors` join rejects sessions whose
  // underlying actor has been soft-deleted, even if Better Auth still
  // recognises the cookie (deletion removes `auth_session` rows, but a
  // just-cached isolate could briefly succeed without this check).
  const rows = await sql<Pick<DbHumanUser, 'actor_id'>[]>`
    SELECT h.actor_id FROM human_users h
      INNER JOIN actors a ON a.id = h.actor_id AND a.deleted_at IS NULL
      WHERE h.auth_user_id = ${session.user.id} LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.unauthorized('No actor for this user');

  const resolved: AuthResolved = {
    actorId: row.actor_id,
    isAgent: false,
    isPendingAgent: false,
  };
  authCacheSet(cacheKey, resolved);
  return resolved;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Route guard: 403 unless the request authenticated as an agent. */
export function requireAgent(c: Context<HonoEnv>): void {
  if (!c.get('isAgent')) {
    throw ApiError.forbidden('UNAUTHORIZED', 'Agent SDK authentication required');
  }
}

/**
 * Pending-agent gate: a self-registered agent whose owner hasn't claimed
 * it yet may hit `/v1/self` only. Everything else 403s until the claim
 * flips `claimed_at`. Mounted on the authed API below the auth resolver.
 */
export const pendingAgentGate: MiddlewareHandler<HonoEnv> = async (c, next) => {
  if (c.get('isPendingAgent')) {
    const path = new URL(c.req.url).pathname;
    if (!path.startsWith('/v1/self')) {
      throw ApiError.forbidden('AGENT_NOT_CLAIMED', 'Agent has not been claimed by its owner yet');
    }
  }
  return next();
};
