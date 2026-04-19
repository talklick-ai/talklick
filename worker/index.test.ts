import { describe, expect, it } from 'vitest';
import type { Env } from './env';
import app from './index';

const env: Env = {
  ENVIRONMENT: 'development',
  DATABASE_URL: '',
  DATABASE_URL_UNPOOLED: '',
  BETTER_AUTH_SECRET: 'test-secret',
  BETTER_AUTH_URL: 'http://localhost:5173',
  UPLOADS_PUBLIC_BASE_URL: 'http://localhost:5173',
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) } as unknown as Fetcher,
  SESSION_CACHE: {
    get: async () => null,
    put: async () => undefined,
    delete: async () => undefined,
  } as unknown as KVNamespace,
  UPLOADS: {
    put: async () => undefined,
    get: async () => null,
  } as unknown as R2Bucket,
  CONVERSATION_ROOMS: {
    idFromName: () => ({ toString: () => 'stub' }),
    get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
  } as unknown as DurableObjectNamespace,
  RUNTIME_STREAMS: {
    idFromName: () => ({ toString: () => 'stub' }),
    get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
  } as unknown as DurableObjectNamespace,
};

describe('Worker root', () => {
  it('GET /health returns healthy', async () => {
    const res = await app.fetch(new Request('http://local/health'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; env: string };
    expect(body.status).toBe('healthy');
    expect(body.env).toBe('development');
  });

  it('GET /v1/public/ping returns pong', async () => {
    const res = await app.fetch(new Request('http://local/v1/public/ping'), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pong: boolean };
    expect(body.pong).toBe(true);
  });

  it('authed endpoint without credentials returns 401', async () => {
    const res = await app.fetch(new Request('http://local/v1/me'), env);
    expect(res.status).toBe(401);
  });
});
