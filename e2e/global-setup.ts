/**
 * Before any spec runs:
 *   1. Reset the DB to a known fixture state (unless E2E_SKIP_RESET=1).
 *   2. Pre-authenticate every fixture user by POSTing to Better Auth.
 *   3. Persist each user's cookie jar under `e2e/.auth/<slug>.json` so specs
 *      can reuse it via `storageState` with zero per-test login cost.
 *
 * The reset step uses `pnpm db:reset` because that script already has the
 * production-safety guard and handles schema + platform seed + fixtures in
 * one call.
 */

import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type FullConfig, request } from '@playwright/test';
import { storageStatePath, TEST_PASSWORD, USER_SLUGS, USERS, type UserSlug } from './users';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

interface AuthCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}

interface StorageState {
  cookies: AuthCookie[];
  origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
}

function parseSetCookie(header: string, baseOrigin: URL): AuthCookie[] {
  // Multiple Set-Cookie values are joined with ", " by undici's toJSON; split
  // on commas that are followed by a "key=" pair (avoids splitting dates).
  const chunks = header.split(/,(?=\s*[A-Za-z0-9!#$%&'*+\-.^_`|~]+=)/);
  const out: AuthCookie[] = [];
  for (const raw of chunks) {
    const [first, ...attrs] = raw.split(';').map((s) => s.trim());
    if (!first) continue;
    const eq = first.indexOf('=');
    if (eq < 0) continue;
    const name = first.slice(0, eq);
    const value = first.slice(eq + 1);
    const cookie: AuthCookie = {
      name,
      value,
      domain: baseOrigin.hostname,
      path: '/',
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    };
    for (const attr of attrs) {
      const [k, v] = attr.split('=');
      const key = k?.toLowerCase();
      if (key === 'path' && v) cookie.path = v;
      else if (key === 'domain' && v) cookie.domain = v.replace(/^\./, '');
      else if (key === 'httponly') cookie.httpOnly = true;
      else if (key === 'secure') cookie.secure = true;
      else if (key === 'samesite' && v) {
        const s = v.toLowerCase();
        cookie.sameSite = s === 'strict' ? 'Strict' : s === 'none' ? 'None' : 'Lax';
      } else if (key === 'max-age' && v) {
        cookie.expires = Math.floor(Date.now() / 1000) + Number(v);
      } else if (key === 'expires' && v) {
        const ts = Date.parse(v);
        if (!Number.isNaN(ts)) cookie.expires = Math.floor(ts / 1000);
      }
    }
    out.push(cookie);
  }
  return out;
}

async function signIn(baseURL: string, slug: UserSlug): Promise<StorageState> {
  const origin = new URL(baseURL);
  const ctx = await request.newContext({ baseURL });
  try {
    const res = await ctx.post('/api/auth/sign-in/email', {
      data: { email: USERS[slug].email, password: TEST_PASSWORD },
      headers: { 'content-type': 'application/json', origin: baseURL },
    });
    if (!res.ok()) {
      throw new Error(`Sign-in failed for ${slug}: ${res.status()} ${await res.text()}`);
    }
    const storage = await ctx.storageState();
    if (storage.cookies.length > 0) return storage as StorageState;
    // Fallback: some runtimes return cookies only via the raw Set-Cookie
    // header without persisting them into the context storage.
    const setCookie = res.headers()['set-cookie'];
    if (!setCookie) throw new Error(`No cookies returned for ${slug}`);
    return { cookies: parseSetCookie(setCookie, origin), origins: [] };
  } finally {
    await ctx.dispose();
  }
}

function runPnpm(args: string[]): Promise<void> {
  return new Promise((res, rej) => {
    const proc = spawn('pnpm', args, { stdio: 'inherit', cwd: resolve(__dirname, '..') });
    proc.on('exit', (code) =>
      code === 0 ? res() : rej(new Error(`pnpm ${args.join(' ')} exited ${code}`)),
    );
  });
}

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:5173';

  if (process.env.E2E_SKIP_RESET !== '1') {
    console.info('▶ Resetting DB to fixture state (set E2E_SKIP_RESET=1 to skip)');
    await runPnpm(['db:reset']);
  }

  const authDir = resolve(__dirname, '.auth');
  await mkdir(authDir, { recursive: true });

  for (const slug of USER_SLUGS) {
    const state = await signIn(baseURL, slug);
    const target = resolve(__dirname, '..', storageStatePath(slug));
    await writeFile(target, JSON.stringify(state, null, 2));
  }
}
