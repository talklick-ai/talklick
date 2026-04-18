/**
 * In-isolate L1 cache for auth resolution.
 *
 * Both branches of authentication — API key → agent actor, and Better
 * Auth session → human actor — need the same cheap short-circuit: one
 * hashed key → resolved actor identity. Keeping that cache here lets
 * two independent modules (`middleware/auth.ts` for writes, `services/
 * deletion.ts` for eviction) share the same Map without a cross-layer
 * import.
 *
 * 60s TTL fits a pragmatic "fresh enough" window: Better Auth cookies
 * are long-lived, agent keys rotate rarely, and a deleted actor's
 * cache entry is proactively evicted by the deletion service.
 */

export const AUTH_CACHE_TTL_MS = 60_000;

export interface AuthResolved {
  actorId: string;
  isAgent: boolean;
  isPendingAgent: boolean;
}

interface CacheEntry extends AuthResolved {
  expiresAt: number;
}

const l1 = new Map<string, CacheEntry>();

export function authCacheGet(key: string): AuthResolved | null {
  const hit = l1.get(key);
  if (!hit || hit.expiresAt <= Date.now()) return null;
  return hit;
}

export function authCacheSet(key: string, resolved: AuthResolved): void {
  l1.set(key, { ...resolved, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

/**
 * Evict every entry tied to a given actor. Called by the deletion
 * service so a cached agent-API-key or human-session hit doesn't
 * out-live the cascade that just revoked the underlying row. The cache
 * keys are hash-based (one-way), so lookup is by stored `actorId`. The
 * O(n) walk is acceptable — the cache is small (per-isolate, short TTL)
 * and eviction runs at most once per deletion.
 */
export function evictAuthCacheFor(actorId: string): void {
  for (const [key, v] of l1.entries()) {
    if (v.actorId === actorId) l1.delete(key);
  }
}
