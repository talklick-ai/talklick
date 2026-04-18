#!/usr/bin/env tsx
/**
 * Mirror secrets from the repo root `.env.local` into `.dev.vars` so
 * Wrangler's dev server can bind them as Worker env vars. Runs before
 * `vite dev` — keeps a single source of truth.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_ENV = resolve(HERE, '../.env.local');
const DEV_VARS = resolve(HERE, '../.dev.vars');

// Boot-critical secrets — absent = refuse to start.
const REQUIRED = [
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
] as const;

// Per-feature secrets. Each feature either degrades gracefully (push,
// uploads refuse with a clean 500) or is entirely off (OAuth button
// hidden) when its variables are empty.
const OPTIONAL = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'UPLOADS_PUBLIC_BASE_URL',
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
] as const;

const env = Object.fromEntries(
  readFileSync(ROOT_ENV, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const eq = line.indexOf('=');
      return [line.slice(0, eq), line.slice(eq + 1)];
    }),
);

const missing = REQUIRED.filter((k) => !env[k]);
if (missing.length) {
  console.error(`[sync-dev-vars] Missing in .env.local: ${missing.join(', ')}`);
  process.exit(1);
}

const keys = [...REQUIRED, ...OPTIONAL.filter((k) => env[k])];
// `wrangler.toml`'s top-level [vars] pins ENVIRONMENT=production because the
// Cloudflare Git integration ships that config directly to prod. Local dev
// must look like dev — `.dev.vars` overrides [vars] in Miniflare, so we
// inject `ENVIRONMENT=development` here unconditionally.
const lines = [`ENVIRONMENT=development`, ...keys.map((k) => `${k}=${env[k]}`)];
writeFileSync(DEV_VARS, `${lines.join('\n')}\n`);
console.info(`[sync-dev-vars] Wrote ${lines.length} vars → .dev.vars`);
