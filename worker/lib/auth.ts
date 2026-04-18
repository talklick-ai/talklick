import { Pool } from '@neondatabase/serverless';
import { type LogLevel, log } from '@shared';
import { betterAuth } from 'better-auth';
import type { Context } from 'hono';
import type { HonoEnv } from '../env';

/**
 * Build a Better Auth instance bound to the current request's env.
 *
 * Storage layout:
 *   - Primary: Neon WebSocket Pool. Better Auth detects the pg-compatible
 *     `connect` method and wraps it in a Kysely PostgresDialect internally,
 *     so no explicit adapter package is required. Sessions/users/accounts
 *     live in `public.auth_*` tables from migrations/schema.sql.
 *   - Secondary: SESSION_CACHE KV, used for transient state (rate-limit
 *     counters, session cache). Keeps Neon traffic down on the hot path.
 *
 * The pool is a lazy module-level singleton per isolate. Cloudflare reuses
 * isolates across requests when it can, so one WebSocket handshake amortizes
 * over many requests; when the isolate is reaped the pool goes with it —
 * no explicit `end()` needed and, crucially, no risk of closing the pool
 * while Better Auth still has queries in flight (which is what a previous
 * `waitUntil(pool.end())` attempt caused).
 */
let poolSingleton: Pool | null = null;
let poolSingletonUrl: string | null = null;

function getAuthPool(connectionString: string): Pool {
  if (poolSingleton && poolSingletonUrl === connectionString) return poolSingleton;
  // URL changed (dev env swap, secret rotate) — abandon the old pool; we
  // don't call .end() because any half-finished queries would hit the same
  // bug we're trying to avoid, and dangling WebSockets get GC'd with the
  // isolate regardless.
  poolSingleton = new Pool({ connectionString });
  poolSingletonUrl = connectionString;
  return poolSingleton;
}

export function createAuth(c: Context<HonoEnv>) {
  const env = c.env;
  const pool = getAuthPool(env.DATABASE_URL);

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL],

    // Route BA's internal logs through our structured logger so the
    // `request_id` correlation works and nothing silently swallows the
    // real error behind a generic 500 response.
    logger: {
      level: env.ENVIRONMENT === 'production' ? 'warn' : 'info',
      // biome-ignore lint/suspicious/noExplicitAny: BA's log signature is level + message + unknown[]
      log: (level, message, ...args: any[]) => {
        const normalized: LogLevel =
          level === 'debug' || level === 'info' || level === 'warn' || level === 'error'
            ? level
            : 'info';
        log[normalized]('better_auth', { msg: message, args });
      },
    },

    database: pool,

    // ──────────────────────────────────────────────────────────────────
    // Third-party adapter translation — do NOT adopt BA's casing anywhere
    // else in the codebase. Our convention is `wire = snake, code = camel`
    // (see docs/conventions/naming.md); Better Auth's Kysely adapter
    // defaults to camelCase + schema-agnostic table lookups, so we map
    // that to our snake_case columns and the `public.auth_*` tables here.
    // Everything OUTSIDE this `createAuth` stays pure snake on the wire.
    // ──────────────────────────────────────────────────────────────────
    user: {
      modelName: 'auth_user',
      fields: {
        emailVerified: 'email_verified',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    // Session table/field mapping lives in `session` below alongside TTL
    // config — Better Auth merges both under the single `session` key.
    account: {
      modelName: 'auth_account',
      fields: {
        accountId: 'account_id',
        providerId: 'provider_id',
        userId: 'user_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'auth_verification',
      fields: {
        expiresAt: 'expires_at',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },

    secondaryStorage: {
      get: (key) => env.SESSION_CACHE.get(key),
      set: (key, value, ttl) =>
        env.SESSION_CACHE.put(key, value, ttl ? { expirationTtl: ttl } : undefined).then(
          () => undefined,
        ),
      delete: (key) => env.SESSION_CACHE.delete(key),
    },

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      // Password reset flow. Better Auth generates the token + URL; we take
      // care of delivery. Until an email provider is wired, we log the URL
      // — `info` in dev so engineers can grab it from `wrangler tail`,
      // `error` in production so the missing-provider gap is loud in
      // Workers Logs and can't silently ship.
      async sendResetPassword({ user, url }) {
        const prod = env.ENVIRONMENT === 'production';
        log[prod ? 'error' : 'info']('password_reset_url_not_emailed', {
          email: user.email,
          url,
          reason: prod
            ? 'No email provider configured — swap sendResetPassword before launch.'
            : 'dev: no provider wired yet, link logged for manual use.',
        });
      },
      resetPasswordTokenExpiresIn: 60 * 60,
    },

    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          }
        : {}),
      ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? {
            github: {
              clientId: env.GITHUB_CLIENT_ID,
              clientSecret: env.GITHUB_CLIENT_SECRET,
            },
          }
        : {}),
    },

    session: {
      modelName: 'auth_session',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 60 },
    },

    advanced: {
      useSecureCookies: env.ENVIRONMENT === 'production',
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
