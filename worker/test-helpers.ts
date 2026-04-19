/**
 * Shared test helpers: build a Node-runnable `Env` with real DB + stubbed CF
 * bindings, and a `fetchAs(agentSlugOrKey, path, init)` helper that calls the
 * live Hono app with the right `Authorization: Bearer` header.
 *
 * Integration tests assume the fixture graph is loaded (`pnpm db:reset`).
 * They read seeded API keys from `.fixtures/agent-keys.json` — the file is
 * written by `pnpm db:seed:fixtures`.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import type { Env } from './env';
import app from './index';

// Load `.env.local` exactly once per worker so DATABASE_URL etc. are live.
loadEnv({ path: resolve(__dirname, '../.env.local') });

interface FixtureFile {
  password: string;
  users: Record<string, { email: string; actor_id: string }>;
  agents: Array<{ actor_id: string; display_name: string; owner: string; api_key: string }>;
  conversations: string[];
}

function loadFixtureFile(): FixtureFile {
  const path = resolve(__dirname, '../.fixtures/agent-keys.json');
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as FixtureFile;
  } catch (e) {
    throw new Error(
      `Could not read ${path} — run \`pnpm db:reset\` before the test suite. (${(e as Error).message})`,
    );
  }
}

export const fixture = loadFixtureFile();

type AgentSlug = 'alice-butler' | 'alice-scheduler' | 'bob-helper';

const AGENT_DISPLAY_NAME: Record<AgentSlug, string> = {
  'alice-butler': 'Alice Butler',
  'alice-scheduler': 'Alice Scheduler',
  'bob-helper': 'Bob Helper',
};

/** Pick a seeded agent's API key by slug. */
export function apiKeyFor(slug: AgentSlug): string {
  const name = AGENT_DISPLAY_NAME[slug];
  const agent = fixture.agents.find((a) => a.display_name === name);
  if (!agent) throw new Error(`Fixture agent ${slug} (${name}) not found`);
  return agent.api_key;
}

/** Pick a seeded agent's actor id by slug. Same slug namespace as `apiKeyFor`. */
export function agentIdFor(slug: AgentSlug): string {
  const name = AGENT_DISPLAY_NAME[slug];
  const agent = fixture.agents.find((a) => a.display_name === name);
  if (!agent) throw new Error(`Fixture agent ${slug} (${name}) not found`);
  return agent.actor_id;
}

/** Read an actor id for a fixture human. */
export function actorIdFor(slug: 'alice' | 'bob'): string {
  const row = fixture.users[slug];
  if (!row) throw new Error(`Fixture user ${slug} not found`);
  return row.actor_id;
}

function makeKV(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  } as unknown as KVNamespace;
}

export function testEnv(): Env {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL not set — check .env.local');
  return {
    ENVIRONMENT: 'development',
    DATABASE_URL: dbUrl,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED ?? dbUrl,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? 'test-secret',
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? 'http://localhost:5173',
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) } as unknown as Fetcher,
    SESSION_CACHE: makeKV(),
    UPLOADS: {
      put: async () => undefined,
      get: async () => null,
    } as unknown as R2Bucket,
    // DO fan-out is a no-op in tests; REST still works, Playwright covers
    // the websocket path separately.
    CONVERSATION_ROOMS: {
      idFromName: () => ({ toString: () => 'stub' }),
      get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
    } as unknown as DurableObjectNamespace,
    RUNTIME_STREAMS: {
      idFromName: () => ({ toString: () => 'stub' }),
      get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
    } as unknown as DurableObjectNamespace,
  };
}

const env = testEnv();

/** Minimal ExecutionContext for `app.fetch` — waitUntil is a fire-and-forget noop. */
const ctx: ExecutionContext = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
  props: {},
};

interface FetchOpts {
  apiKey?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

export async function call(path: string, opts: FetchOpts = {}): Promise<Response> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.apiKey) headers.Authorization = `Bearer ${opts.apiKey}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const url = path.startsWith('http') ? path : `http://local${path}`;
  return app.fetch(
    new Request(url, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    env,
    ctx,
  );
}

export async function callJson<T = unknown>(
  path: string,
  opts: FetchOpts = {},
): Promise<{ status: number; body: T }> {
  const res = await call(path, opts);
  const text = await res.text();
  const body = text ? (JSON.parse(text) as T) : (undefined as T);
  return { status: res.status, body };
}
