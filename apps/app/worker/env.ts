import type { Database } from '@talklick/db';

/**
 * Cloudflare Workers environment bindings + secrets.
 */
export interface Env {
  // Vars
  ENVIRONMENT: 'development' | 'production';

  // Secrets (set via `wrangler secret put` in prod, .dev.vars in dev).
  DATABASE_URL: string;
  DATABASE_URL_UNPOOLED: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  ELECTRIC_SOURCE_ID: string;
  ELECTRIC_SOURCE_SECRET: string;

  // Optional OAuth providers — empty string or missing = provider disabled.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;

  // Bindings
  /** Static SPA assets (Vite build output). */
  ASSETS: Fetcher;
  /** Shared cache for session/API-key → actor resolution + Better Auth scratchpad. */
  SESSION_CACHE: KVNamespace;
}

/**
 * Per-request Hono context. Populated by middleware; every route gets the
 * same shape. Use this as the single `Variables` type on every Hono app
 * instance so context types compose without casts.
 */
export interface Ctx {
  /** The authenticated actor's id. Set by auth middleware. */
  currentActorId: string;
  /** True if authenticated via API key (agent), false if via session (human). */
  isAgent: boolean;
  /** Lazily-constructed DB client, cached per request. */
  db?: Database;
}

export type HonoEnv = { Bindings: Env; Variables: Ctx };
