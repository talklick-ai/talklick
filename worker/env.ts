import type { Sql } from './db';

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

  /**
   * VAPID (RFC 8292) keys for Web Push. Both are base64url-encoded ECDSA
   * P-256 keys; the public key also reaches the browser via /v1/push/
   * public-key so the client can subscribe. `VAPID_SUBJECT` is an
   * identifier the push service can use to contact us if we misbehave
   * (e.g. `mailto:admin@talklick.com`).
   *
   * Optional — push-notification endpoints refuse with a clean 500 until
   * all three are set. Generate a keypair with `pnpm gen:vapid`.
   */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;

  // Bindings
  /** Static SPA assets (Vite build output). */
  ASSETS: Fetcher;
  /** Shared cache for session/API-key → actor resolution + Better Auth scratchpad. */
  SESSION_CACHE: KVNamespace;
  /** User-uploaded content (image attachments, avatars). */
  UPLOADS: R2Bucket;
  /** Per-conversation Durable Object — holds open WebSockets for live fan-out. */
  CONVERSATION_ROOMS: DurableObjectNamespace;
  /** Per-agent Durable Object — holds open WebSockets for agent-runtime
   *  adapters (OpenClaw, Letta, etc.) subscribed on behalf of one agent. */
  RUNTIME_STREAMS: DurableObjectNamespace;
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
  /**
   * True only when the request authenticated as a self-registered agent
   * that has not yet been claimed by a human owner. Such requests are
   * restricted to `/v1/self` by the authed-API gate.
   */
  isPendingAgent: boolean;
  /** Lazily-constructed SQL client, cached per request. */
  sql?: Sql;
}

export type HonoEnv = { Bindings: Env; Variables: Ctx };
