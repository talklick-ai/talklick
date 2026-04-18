import { ApiError } from '@shared';
import type { Context, MiddlewareHandler } from 'hono';
import type { DbApiKey, DbHumanUser } from '../db';
import type { HonoEnv } from '../env';
import { createAuth } from '../lib/auth';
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
 * The actor-id resolution is cached in a per-isolate Map (L1, ~0ms) so
 * repeated requests on the same instance skip the Better Auth roundtrip.
 */

const TTL_MS = 60_000;
type Resolved = { actorId: string; isAgent: boolean };
const l1 = new Map<string, Resolved & { expiresAt: number }>();

export const authMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const apiKey = c.req.header('Authorization')?.match(/^Bearer (tlk_.+)$/)?.[1] ?? null;
  // Cheap preflight: if there's no credential at all, skip DB/Better-Auth setup.
  if (!apiKey && !hasSessionCookie(c.req.header('Cookie'))) {
    throw ApiError.unauthorized();
  }

  const resolved = apiKey ? await resolveApiKey(c, apiKey) : await resolveHumanSession(c);
  c.set('currentActorId', resolved.actorId);
  c.set('isAgent', resolved.isAgent);
  updateRequestContext({ actor_id: resolved.actorId, is_agent: resolved.isAgent });
  return next();
};

function hasSessionCookie(cookieHeader: string | undefined): boolean {
  if (!cookieHeader) return false;
  return /(?:^|;\s*)(?:__Secure-)?(?:better-auth|neon-auth)\.session_token=/.test(cookieHeader);
}

async function resolveApiKey(c: Context<HonoEnv>, token: string): Promise<Resolved> {
  const cacheKey = `ak:${await sha256Hex(token)}`;
  const cached = l1.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const sql = getSql(c);
  const hashHex = cacheKey.slice(3);
  const rows = await sql<
    Pick<DbApiKey, 'agent_id'>[]
  >`SELECT agent_id FROM api_keys WHERE key_hash = ${hashHex} AND revoked_at IS NULL LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.unauthorized('Invalid API key');

  c.executionCtx.waitUntil(
    sql`UPDATE api_keys SET last_used_at = now() WHERE key_hash = ${hashHex}`.then(
      () => undefined,
      () => undefined,
    ),
  );

  const resolved: Resolved = { actorId: row.agent_id, isAgent: true };
  l1.set(cacheKey, { ...resolved, expiresAt: Date.now() + TTL_MS });
  return resolved;
}

async function resolveHumanSession(c: Context<HonoEnv>): Promise<Resolved> {
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) throw ApiError.unauthorized();

  const cacheKey = `sess:${session.session.id}`;
  const cached = l1.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const sql = getSql(c);
  const rows = await sql<
    Pick<DbHumanUser, 'actor_id'>[]
  >`SELECT actor_id FROM human_users WHERE auth_user_id = ${session.user.id} LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.unauthorized('No actor for this user');

  const resolved: Resolved = { actorId: row.actor_id, isAgent: false };
  l1.set(cacheKey, { ...resolved, expiresAt: Date.now() + TTL_MS });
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
