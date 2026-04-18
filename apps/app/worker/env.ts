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

  /**
   * Public-facing origin the UPLOADS bucket is served from. Typically a
   * custom domain mapped to the R2 bucket (e.g. `https://cdn.talklick.com`)
   * or the bucket's r2.dev preview URL in dev. Optional — boot succeeds
   * without it; the upload route refuses uploads with a clean 500 until
   * it's configured.
   */
  UPLOADS_PUBLIC_BASE_URL?: string;

  // Bindings
  /** Static SPA assets (Vite build output). */
  ASSETS: Fetcher;
  /** Shared cache for session/API-key → actor resolution + Better Auth scratchpad. */
  SESSION_CACHE: KVNamespace;
  /** User-uploaded content (image attachments, avatars). */
  UPLOADS: R2Bucket;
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
