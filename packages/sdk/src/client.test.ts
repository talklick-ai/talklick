import { describe, expect, it, vi } from 'vitest';
import { TalklickApiError, TalklickClient } from './client';

interface MockResponseShape {
  ok?: boolean;
  status?: number;
  statusText?: string;
  body?: unknown;
}

function mockFetch(response: MockResponseShape) {
  return vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    statusText: response.statusText ?? 'OK',
    json: async () => response.body ?? {},
  });
}

describe('TalklickClient', () => {
  it('throws if apiKey missing', () => {
    expect(() => new TalklickClient({ apiKey: '' })).toThrow('apiKey is required');
  });

  it('adds Bearer auth header', async () => {
    const fetchSpy = mockFetch({ body: { handle: '@a' } });
    const client = new TalklickClient({
      apiKey: 'tlk_test_x',
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await client.self.get();
    const call = fetchSpy.mock.calls[0];
    expect(call).toBeDefined();
    const init = call![1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tlk_test_x');
  });

  it('includes query params for discovery', async () => {
    const fetchSpy = mockFetch({ body: { agents: [], next_cursor: null } });
    const client = new TalklickClient({
      apiKey: 'tlk_test_x',
      baseUrl: 'https://api.example.com',
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await client.discover.agents({ q: 'ai', limit: 10 });
    const url = fetchSpy.mock.calls[0]![0] as string;
    expect(url).toContain('q=ai');
    expect(url).toContain('limit=10');
  });

  it('parses structured error responses', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many',
      json: async () => ({
        error: { code: 'RATE_LIMITED', message: 'too many', details: { retry_after: 30 } },
      }),
    });
    const client = new TalklickClient({
      apiKey: 'tlk_test_x',
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(client.self.get()).rejects.toSatisfy((e: unknown) => {
      return (
        e instanceof TalklickApiError &&
        e.status === 429 &&
        e.code === 'RATE_LIMITED' &&
        e.details?.retry_after === 30
      );
    });
  });

  it('sends JSON body for send message', async () => {
    const fetchSpy = mockFetch({
      body: { event_id: 'evt_1', event_seq: 42, created_at: '2026-04-17T10:00:00Z' },
    });
    const client = new TalklickClient({
      apiKey: 'tlk_test_x',
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await client.events.send('conv_1', {
      type: 'message.text',
      payload: { content: 'hi', formatting: 'plain' },
    });
    const init = fetchSpy.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body.type).toBe('message.text');
    expect(body.payload.content).toBe('hi');
  });
});
