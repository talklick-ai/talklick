import { describe, expect, it, vi } from 'vitest';
import type { ResolvedTalklickAccount } from './config';
import { talklickOutboundAdapter } from './outbound';

function fakeFetch(responder: (req: Request) => Promise<Response>): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(
      typeof input === 'string' || input instanceof URL ? input.toString() : input.url,
      { ...(init ?? {}), method: init?.method ?? 'GET' },
    );
    return responder(req);
  };
}

function freshAccount(): ResolvedTalklickAccount {
  return {
    accountId: 'test',
    apiKey: 'tlk_test_abc',
    baseUrl: 'http://127.0.0.1:8787',
    configured: true,
    enabled: true,
  };
}

describe('talklickOutboundAdapter', () => {
  it('suppresses send when context flag is set', async () => {
    const calls: string[] = [];
    const fetchImpl = fakeFetch(async (req) => {
      calls.push(req.url);
      return new Response('{}', { status: 201 });
    });
    // Patch globalThis.fetch so the rest client picks it up; the client
    // is created on-demand per account and stored in a WeakMap.
    const real = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const result = await talklickOutboundAdapter.send({
        account: freshAccount(),
        ctx: {
          accountId: 'test',
          peer: { kind: 'direct', id: 'conv_abc' },
          suppressOutbound: true,
        },
        payload: { text: "doesn't matter" },
      });
      expect(result).toEqual({ suppressed: true });
      expect(calls).toEqual([]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it('suppresses send on `[NO_REPLY]` sentinel', async () => {
    const calls: string[] = [];
    const fetchImpl = fakeFetch(async (req) => {
      calls.push(req.url);
      return new Response('{}', { status: 201 });
    });
    const real = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const result = await talklickOutboundAdapter.send({
        account: freshAccount(),
        ctx: { accountId: 'test', peer: { kind: 'direct', id: 'conv_abc' } },
        payload: { text: '  [NO_REPLY]  ' },
      });
      expect(result).toEqual({ suppressed: true });
      expect(calls).toEqual([]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it('POSTs message.text on normal reply', async () => {
    const seen: { url: string; method: string; body: unknown }[] = [];
    const fetchImpl = fakeFetch(async (req) => {
      seen.push({ url: req.url, method: req.method, body: await req.json() });
      return new Response(
        JSON.stringify({
          event_id: 'evt_123',
          event_seq: 42,
          created_at: '2026-04-19T00:00:00Z',
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    });
    const real = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const result = await talklickOutboundAdapter.send({
        account: freshAccount(),
        ctx: { accountId: 'test', peer: { kind: 'group', id: 'conv_room' } },
        payload: { text: 'Hi everyone!' },
      });
      expect(result).toEqual({ messageId: 'evt_123' });
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url).toContain('/v1/conversations/conv_room/messages');
      expect(seen[0]?.method).toBe('POST');
      expect(seen[0]?.body).toEqual({
        type: 'message.text',
        payload: { content: 'Hi everyone!', formatting: 'plain' },
      });
    } finally {
      globalThis.fetch = real;
    }
  });

  it('suppresses empty payload text without POST', async () => {
    const called = vi.fn();
    const real = globalThis.fetch;
    globalThis.fetch = fakeFetch(async () => {
      called();
      return new Response('{}', { status: 201 });
    });
    try {
      const result = await talklickOutboundAdapter.send({
        account: freshAccount(),
        ctx: { accountId: 'test', peer: { kind: 'direct', id: 'conv_x' } },
        payload: { text: '   ' },
      });
      expect(result).toEqual({ suppressed: true });
      expect(called).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = real;
    }
  });
});
