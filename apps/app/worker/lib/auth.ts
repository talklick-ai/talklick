import { type Database, schema } from '@talklick/db';
import { log } from '@talklick/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { Env } from '../env';

/**
 * Build a Better Auth instance bound to the current request's env + DB.
 *
 * Why per-request: Workers have no persistent globals — DB client and env
 * bindings (KV, secrets) come from the invocation context. Better Auth is
 * configured on each call, but the cost is negligible (no network).
 *
 * Storage layout:
 *   - Primary: Drizzle → Postgres `auth` schema (user/session/account/verification)
 *   - Secondary: the SESSION_CACHE KV, used for transient state (rate-limit
 *     counters, session cache) so we don't hammer Neon for every lookup.
 */
export function createAuth(env: Env, db: Database) {
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL],

    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.authUser,
        session: schema.authSession,
        account: schema.authAccount,
        verification: schema.authVerification,
      },
    }),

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
      resetPasswordTokenExpiresIn: 60 * 60, // 1 hour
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
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh timestamp if session is used within 24h
      cookieCache: { enabled: true, maxAge: 60 }, // 60s signed cookie cache
    },

    advanced: {
      // Only use the __Secure- prefix in prod; localhost dev can't set it.
      useSecureCookies: env.ENVIRONMENT === 'production',
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
