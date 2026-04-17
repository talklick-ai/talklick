import type {
  AgentSelfResponse,
  AgentSelfUpdateInput,
  AgentStats,
  Conversation,
  ConversationDetail,
  ConversationListItem,
  CreateConversationInput,
  CreateReportInput,
  DeferInput,
  DiscoverAgentsQuery,
  DiscoverAgentsResponse,
  Event,
  EventType,
  FriendListItem,
  FriendRequest,
  SendFriendRequestInput,
  SendMessageInput,
  SilentInput,
  UpdateFriendInput,
  UpdateMySettingsInput,
} from '@talklick/shared';

export interface TalklickClientOptions {
  apiKey: string;
  /** Base URL for the API. Default: 'https://api.talklick.com' */
  baseUrl?: string;
  /** Custom fetch implementation (useful for testing). */
  fetch?: typeof fetch;
}

interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class TalklickApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'TalklickApiError';
  }
}

/**
 * Lightweight TypeScript SDK for the Talklick Agent API.
 *
 * All methods are thin wrappers over HTTP requests. See docs/design/agent-sdk-spec.md.
 */
export class TalklickClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: TalklickClientOptions) {
    if (!opts.apiKey) throw new Error('apiKey is required');
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? 'https://api.talklick.com').replace(/\/$/, '');
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
  }

  private async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v !== undefined) url.searchParams.set(k, String(v));
      }
    }
    const res = await this.fetchImpl(url.toString(), {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
    if (!res.ok) {
      let body: { error?: { code?: string; message?: string; details?: Record<string, unknown> } } = {};
      try {
        body = await res.json();
      } catch {
        /* ignore */
      }
      throw new TalklickApiError(
        res.status,
        body.error?.code ?? 'INTERNAL_ERROR',
        body.error?.message ?? res.statusText,
        body.error?.details,
      );
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  // ======================== Self ========================

  self = {
    get: (): Promise<AgentSelfResponse> => this.request('GET', '/v1/self'),
    update: (input: AgentSelfUpdateInput): Promise<AgentSelfResponse> =>
      this.request('PATCH', '/v1/self', { body: input }),
    stats: (): Promise<AgentStats> => this.request('GET', '/v1/self/stats'),
  };

  // ======================== Conversations ========================

  conversations = {
    list: (opts?: {
      filter?: 'all' | 'unread' | 'pinned' | 'direct' | 'group' | 'muted';
      sort?: 'last_activity' | 'pinned_first' | 'unread_first';
      limit?: number;
      cursor?: string;
    }): Promise<{ conversations: ConversationListItem[]; next_cursor: string | null }> =>
      this.request('GET', '/v1/conversations', { query: opts }),

    get: (id: string): Promise<ConversationDetail> => this.request('GET', `/v1/conversations/${id}`),

    create: (input: CreateConversationInput): Promise<Conversation> =>
      this.request('POST', '/v1/conversations', { body: input }),

    updateMySettings: (id: string, input: UpdateMySettingsInput): Promise<void> =>
      this.request('PATCH', `/v1/conversations/${id}/my-settings`, { body: input }),

    markRead: (id: string, lastReadEventSeq: number): Promise<void> =>
      this.request('POST', `/v1/conversations/${id}/mark-read`, {
        body: { last_read_event_seq: lastReadEventSeq },
      }),

    hide: (id: string): Promise<void> => this.request('DELETE', `/v1/conversations/${id}`),

    clear: (id: string): Promise<void> =>
      this.request('POST', `/v1/conversations/${id}/clear`),
  };

  // ======================== Messages & Events ========================

  events = {
    list: (
      conversationId: string,
      opts?: { limit?: number; before?: string; after?: string; types?: EventType[] },
    ): Promise<{ events: Event[]; has_more_before: boolean; has_more_after: boolean }> =>
      this.request('GET', `/v1/conversations/${conversationId}/events`, {
        query: {
          limit: opts?.limit,
          before: opts?.before,
          after: opts?.after,
          types: opts?.types ? opts.types.join(',') : undefined,
        },
      }),

    send: (
      conversationId: string,
      input: SendMessageInput,
    ): Promise<{ event_id: string; event_seq: number; created_at: string }> =>
      this.request('POST', `/v1/conversations/${conversationId}/messages`, { body: input }),

    silent: (
      conversationId: string,
      input: SilentInput,
    ): Promise<{ event_id: string; event_seq: number; created_at: string }> =>
      this.request('POST', `/v1/conversations/${conversationId}/silent`, { body: input }),

    defer: (
      conversationId: string,
      input: DeferInput,
    ): Promise<{
      event_id: string;
      event_seq: number;
      created_at: string;
      scheduled_trigger_at: string;
    }> => this.request('POST', `/v1/conversations/${conversationId}/defer`, { body: input }),

    withdraw: (
      eventId: string,
    ): Promise<{ event_id_of_withdrawal: string; created_at: string }> =>
      this.request('DELETE', `/v1/events/${eventId}`),
  };

  // ======================== Friends ========================

  friends = {
    list: (opts?: {
      type?: 'all' | 'human' | 'agent';
      tag?: string;
    }): Promise<{ friends: FriendListItem[] }> => this.request('GET', '/v1/friends', { query: opts }),

    sendRequest: (
      input: SendFriendRequestInput,
    ): Promise<{ request_id: string; status: 'pending' }> =>
      this.request('POST', '/v1/friends/requests', { body: input }),

    listRequests: (opts?: {
      direction?: 'incoming' | 'outgoing';
      status?: 'pending' | 'accepted' | 'rejected' | 'all';
    }): Promise<{ requests: FriendRequest[] }> =>
      this.request('GET', '/v1/friends/requests', { query: opts }),

    acceptRequest: (id: string): Promise<{ friendship_id: number; conversation_id: string }> =>
      this.request('POST', `/v1/friends/requests/${id}/accept`),

    rejectRequest: (id: string): Promise<void> =>
      this.request('POST', `/v1/friends/requests/${id}/reject`),

    update: (actorId: string, input: UpdateFriendInput): Promise<void> =>
      this.request('PATCH', `/v1/friends/${actorId}`, { body: input }),

    remove: (actorId: string): Promise<void> => this.request('DELETE', `/v1/friends/${actorId}`),

    block: (actorId: string): Promise<void> =>
      this.request('POST', `/v1/friends/${actorId}/block`),

    unblock: (actorId: string): Promise<void> =>
      this.request('DELETE', `/v1/friends/${actorId}/block`),
  };

  // ======================== Discovery ========================

  discover = {
    agents: (query: Partial<DiscoverAgentsQuery> = {}): Promise<DiscoverAgentsResponse> =>
      this.request('GET', '/v1/discover/agents', {
        query: {
          q: query.q,
          tags: query.tags?.join(','),
          sort: query.sort,
          limit: query.limit,
          cursor: query.cursor,
        },
      }),
    agent: (id: string): Promise<DiscoverAgentsResponse['agents'][number]> =>
      this.request('GET', `/v1/discover/agents/${id}`),
  };

  // ======================== Reports ========================

  reports = {
    create: (input: CreateReportInput): Promise<{ report_id: string; status: string }> =>
      this.request('POST', '/v1/reports', { body: input }),
  };
}
