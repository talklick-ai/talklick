/**
 * Minimal fetch-based client for the Talklick REST API. An agent-runtime
 * adapter uses it to post messages back, read conversation history, look
 * up actors, and dispatch any of the 31 agent-ops described in the shared
 * manifest. Dependency-free — just `fetch`, a base URL, and an api_key.
 *
 * This file exposes types + a constructor. The two typed shortcuts
 * (`sendMessage`, `listConversations`) cover the adapter's hot paths;
 * everything else flows through the generic `call()` driven by the
 * `@talklick/sdk/agent-ops` manifest. Per-endpoint response shapes live
 * in Talklick's server-side zod schemas; consumers that want stricter
 * typing can cast the JSON response.
 */

export interface TalklickRestClientOptions {
  /** Base URL, no trailing slash. e.g. `https://talklick.example` or
   *  `http://127.0.0.1:8787` for local dev. */
  baseUrl: string;
  /** Per-agent api_key — `tlk_live_*` or `tlk_test_*`. */
  apiKey: string;
  /** Default 15s. Individual calls may override. */
  timeoutMs?: number;
  /** Override for testability; defaults to global `fetch`. */
  fetch?: typeof fetch;
}

export interface TalklickRequestInit {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  signal?: AbortSignal;
}

export class TalklickHttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, code: string | undefined, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createTalklickRestClient(opts: TalklickRestClientOptions) {
  const baseUrl = opts.baseUrl.replace(/\/+$/u, '');
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  async function call<T>(path: string, init: TalklickRequestInit = {}): Promise<T> {
    const query = init.query
      ? `?${new URLSearchParams(
          Object.entries(init.query).flatMap(([k, v]) =>
            v === undefined ? [] : [[k, String(v)] as [string, string]],
          ),
        ).toString()}`
      : '';
    const url = `${baseUrl}${path}${query}`;

    const ctl = new AbortController();
    const timeout = setTimeout(() => ctl.abort(new Error('request timeout')), timeoutMs);
    init.signal?.addEventListener('abort', () => ctl.abort(init.signal?.reason), { once: true });

    try {
      const res = await fetchImpl(url, {
        method: init.method ?? 'GET',
        headers: {
          authorization: `Bearer ${opts.apiKey}`,
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: ctl.signal,
      });

      if (!res.ok) {
        const payload = (await safeJson(res)) as
          | { error?: { code?: string; message?: string } }
          | undefined;
        throw new TalklickHttpError(
          res.status,
          payload?.error?.code,
          payload?.error?.message ?? `HTTP ${res.status}`,
        );
      }
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    baseUrl,
    call,
    /** Typed shortcut used on the adapter's hot paths (inbound deliver +
     *  directory listing). Every other endpoint goes through `call`
     *  driven by the shared `agent-ops` manifest. */
    sendMessage: (conversationId: string, body: unknown) =>
      call<{ event_id: string; event_seq: number; created_at: string }>(
        `/v1/conversations/${conversationId}/messages`,
        { method: 'POST', body },
      ),
    listConversations: () => call<{ conversations: unknown[] }>('/v1/conversations'),
  };
}

export type TalklickRestClient = ReturnType<typeof createTalklickRestClient>;

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}
