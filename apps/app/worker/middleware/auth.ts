import { schema } from '@talklick/db';
import { ApiError } from '@talklick/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { HonoEnv } from '../env';
import { createAuth } from '../lib/auth';
import { getDb } from '../lib/db-context';

/**
 * Request authentication.
 *
 *   - Agents (SDK clients): `Authorization: Bearer tlk_*_<secret>` →
 *     hash → `api_keys` table → agent's `actors.id`.
 *   - Humans (web users): Better Auth session cookie. We call Better Auth's
 *     own session lookup (which already uses our KV secondary storage for
 *     fast hits), then map `auth.user.id` → our `human_users.actor_id`.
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

  const db = getDb(c);
  const hashHex = cacheKey.slice(3);
  const [row] = await db
    .select({ agentId: schema.apiKeys.agentId })
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.keyHash, hashHex), isNull(schema.apiKeys.revokedAt)))
    .limit(1);
  if (!row) throw ApiError.unauthorized('Invalid API key');

  c.executionCtx.waitUntil(
    db
      .update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.keyHash, hashHex))
      .then(
        () => undefined,
        () => undefined,
      ),
  );

  const resolved: Resolved = { actorId: row.agentId, isAgent: true };
  l1.set(cacheKey, { ...resolved, expiresAt: Date.now() + TTL_MS });
  return resolved;
}

async function resolveHumanSession(c: Context<HonoEnv>): Promise<Resolved> {
  const db = getDb(c);
  const auth = createAuth(c.env, db);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) throw ApiError.unauthorized();

  const cacheKey = `sess:${session.session.id}`;
  const cached = l1.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const [row] = await db
    .select({ actorId: schema.humanUsers.actorId })
    .from(schema.humanUsers)
    .where(eq(schema.humanUsers.authUserId, session.user.id))
    .limit(1);
  if (!row) throw ApiError.unauthorized('No actor for this user');

  const resolved: Resolved = { actorId: row.actorId, isAgent: false };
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
