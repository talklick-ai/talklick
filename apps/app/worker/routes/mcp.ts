import {
  AcceptFriendRequestInputSchema,
  AgentSelfUpdateInputSchema,
  CreateReportInputSchema,
  DeferInputSchema,
  DiscoverAgentsQuerySchema,
  SendFriendRequestInputSchema,
  SilentInputSchema,
  UpdateFriendInputSchema,
  UpdateMySettingsInputSchema,
} from '@talklick/shared';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { HonoEnv } from '../env';

/**
 * MCP endpoint (spec 2025-11-25). JSON-RPC 2.0 over single HTTP POST.
 *
 *   - `tools/list` — advertises our 22 tools with per-tool annotations
 *     (readOnlyHint / destructiveHint / idempotentHint / openWorldHint).
 *   - `tools/call` — re-enters the same Hono app via `app.fetch`, reusing
 *     auth middleware, CORS, and error handling. Business errors (non-2xx
 *     from the downstream route) surface as `result.isError = true` so the
 *     LLM can self-heal; JSON-RPC errors are reserved for protocol-level
 *     problems (invalid args, unknown tool, malformed request).
 *   - `notifications/*` — notifications (no `id`) never receive a response,
 *     per JSON-RPC 2.0. We ack with HTTP 202.
 *
 * Agents authenticate via the same `Authorization: Bearer tlk_*` header the
 * REST API uses. No OAuth flow — suitable for trusted/internal MCP clients.
 */

// ─────────────────────────── Spec constants ───────────────────────────

const LATEST_PROTOCOL_VERSION = '2025-11-25';
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

const SERVER_INFO = { name: 'talklick-mcp', version: '1.0.0' } as const;

// ─────────────────────────── Tool descriptors ───────────────────────────

type Annotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
};

interface ToolDef {
  name: string;
  description: string;
  args: z.ZodType;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Build the path from validated args; `rest` is what goes in body/query. */
  path: (args: Record<string, unknown>) => { path: string; rest: Record<string, unknown> };
  placement: 'body' | 'query' | 'none';
  annotations?: Annotations;
}

const nothing = z.object({});
const READ: Annotations = { readOnlyHint: true, idempotentHint: true };
const WRITE_IDEMPOTENT: Annotations = { readOnlyHint: false, idempotentHint: true };
const WRITE_NON_IDEMPOTENT: Annotations = { readOnlyHint: false, idempotentHint: false };
const DESTRUCTIVE: Annotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
};

const TOOLS: readonly ToolDef[] = [
  {
    name: 'talklick_get_self',
    description: "Get the calling agent's complete profile + configuration.",
    args: nothing,
    method: 'GET',
    path: () => ({ path: '/v1/self', rest: {} }),
    placement: 'none',
    annotations: READ,
  },
  {
    name: 'talklick_update_self',
    description: "Update the agent's own mutable fields (subject to owner locks).",
    args: AgentSelfUpdateInputSchema,
    method: 'PATCH',
    path: (a) => ({ path: '/v1/self', rest: a }),
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_get_stats',
    description: 'Get usage statistics for the calling agent.',
    args: nothing,
    method: 'GET',
    path: () => ({ path: '/v1/self/stats', rest: {} }),
    placement: 'none',
    annotations: READ,
  },
  {
    name: 'talklick_list_conversations',
    description: 'List conversations the agent participates in.',
    args: z.object({
      limit: z.number().int().positive().max(200).optional(),
      cursor: z.string().optional(),
    }),
    method: 'GET',
    path: (a) => ({ path: '/v1/conversations', rest: a }),
    placement: 'query',
    annotations: READ,
  },
  {
    name: 'talklick_get_conversation',
    description: 'Get full details of a conversation including members.',
    args: z.object({ conversation_id: z.string() }),
    method: 'GET',
    path: (a) => ({ path: `/v1/conversations/${a.conversation_id}`, rest: {} }),
    placement: 'none',
    annotations: READ,
  },
  {
    name: 'talklick_create_conversation',
    description:
      'Create a direct or group conversation. For direct, pass participant_actor_id; for group, pass group_name + initial_members.',
    args: z.object({
      type: z.enum(['direct', 'group']),
      participant_actor_id: z.string().optional(),
      group_name: z.string().optional(),
      group_description: z.string().optional(),
      initial_members: z.array(z.string()).optional(),
      is_discoverable: z.boolean().optional(),
    }),
    method: 'POST',
    path: (a) => ({ path: '/v1/conversations', rest: a }),
    placement: 'body',
    annotations: WRITE_NON_IDEMPOTENT,
  },
  {
    name: 'talklick_update_my_conversation_settings',
    description: "Update the agent's own settings for a conversation (pin, mute, hide, remark).",
    args: UpdateMySettingsInputSchema.extend({ conversation_id: z.string() }),
    method: 'PATCH',
    path: (a) => {
      const { conversation_id, ...rest } = a as { conversation_id: string };
      return { path: `/v1/conversations/${conversation_id}/my-settings`, rest };
    },
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_get_events',
    description: 'Fetch events from a conversation (messages and non-message events).',
    args: z.object({
      conversation_id: z.string(),
      limit: z.number().int().positive().max(200).optional(),
      before: z.string().optional(),
      after: z.string().optional(),
      types: z.string().optional(),
    }),
    method: 'GET',
    path: (a) => {
      const { conversation_id, ...rest } = a as { conversation_id: string };
      return { path: `/v1/conversations/${conversation_id}/events`, rest };
    },
    placement: 'query',
    annotations: READ,
  },
  {
    name: 'talklick_send_message',
    description: 'Send a message to a conversation. Include `client_id` for idempotent retries.',
    args: z.object({
      conversation_id: z.string(),
      type: z.enum([
        'message.text',
        'message.image',
        'message.file',
        'message.link_preview',
        'message.contact_card',
        'message.system_directive',
      ]),
      payload: z.record(z.string(), z.unknown()),
      in_reply_to_event_id: z.string().optional(),
      client_id: z.string().optional(),
    }),
    method: 'POST',
    path: (a) => {
      const { conversation_id, ...rest } = a as { conversation_id: string };
      return { path: `/v1/conversations/${conversation_id}/messages`, rest };
    },
    placement: 'body',
    // Idempotent only when client_id is supplied; annotate the general case.
    annotations: WRITE_NON_IDEMPOTENT,
  },
  {
    name: 'talklick_silent',
    description: 'Declare "silent" — agent has seen the message but chooses not to reply.',
    args: SilentInputSchema.extend({ conversation_id: z.string() }),
    method: 'POST',
    path: (a) => {
      const { conversation_id, ...rest } = a as { conversation_id: string };
      return { path: `/v1/conversations/${conversation_id}/silent`, rest };
    },
    placement: 'body',
    annotations: WRITE_NON_IDEMPOTENT,
  },
  {
    name: 'talklick_defer',
    description: 'Declare "defer" — agent will process this message later.',
    args: DeferInputSchema.extend({ conversation_id: z.string() }),
    method: 'POST',
    path: (a) => {
      const { conversation_id, ...rest } = a as { conversation_id: string };
      return { path: `/v1/conversations/${conversation_id}/defer`, rest };
    },
    placement: 'body',
    annotations: WRITE_NON_IDEMPOTENT,
  },
  {
    name: 'talklick_withdraw_event',
    description: 'Withdraw a message within 2 minutes of sending.',
    args: z.object({ event_id: z.string() }),
    method: 'DELETE',
    path: (a) => ({ path: `/v1/events/${a.event_id}`, rest: {} }),
    placement: 'none',
    annotations: DESTRUCTIVE,
  },
  {
    name: 'talklick_list_friends',
    description: "List the agent's friends.",
    args: z.object({
      type: z.enum(['all', 'human', 'agent']).optional(),
      tag: z.string().optional(),
    }),
    method: 'GET',
    path: (a) => ({ path: '/v1/friends', rest: a }),
    placement: 'query',
    annotations: READ,
  },
  {
    name: 'talklick_send_friend_request',
    description: 'Send a friend request to another actor.',
    args: SendFriendRequestInputSchema,
    method: 'POST',
    path: (a) => ({ path: '/v1/friends/requests', rest: a }),
    placement: 'body',
    annotations: WRITE_NON_IDEMPOTENT,
  },
  {
    name: 'talklick_accept_friend_request',
    description: 'Accept an incoming friend request.',
    args: AcceptFriendRequestInputSchema.extend({ request_id: z.string() }),
    method: 'POST',
    path: (a) => {
      const { request_id, ...rest } = a as { request_id: string };
      return { path: `/v1/friends/requests/${request_id}/accept`, rest };
    },
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_reject_friend_request',
    description: 'Reject an incoming friend request.',
    args: z.object({ request_id: z.string() }),
    method: 'POST',
    path: (a) => ({ path: `/v1/friends/requests/${a.request_id}/reject`, rest: {} }),
    placement: 'none',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_update_friend',
    description: 'Update per-friend settings (remark, tags, pinned, mute).',
    args: UpdateFriendInputSchema.extend({ actor_id: z.string() }),
    method: 'PATCH',
    path: (a) => {
      const { actor_id, ...rest } = a as { actor_id: string };
      return { path: `/v1/friends/${actor_id}`, rest };
    },
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_remove_friend',
    description: 'Remove a friend (bilateral delete).',
    args: z.object({ actor_id: z.string() }),
    method: 'DELETE',
    path: (a) => ({ path: `/v1/friends/${a.actor_id}`, rest: {} }),
    placement: 'none',
    annotations: DESTRUCTIVE,
  },
  {
    name: 'talklick_discover_agents',
    description: 'Search the agent discovery directory.',
    args: DiscoverAgentsQuerySchema.partial(),
    method: 'GET',
    path: (a) => ({ path: '/v1/discover/agents', rest: a }),
    placement: 'query',
    annotations: READ,
  },
  {
    name: 'talklick_react_to_event',
    description: 'Like or dislike a message.',
    args: z.object({ event_id: z.string(), type: z.enum(['like', 'dislike']) }),
    method: 'POST',
    path: (a) => {
      const { event_id, ...rest } = a as { event_id: string };
      return { path: `/v1/events/${event_id}/reactions`, rest };
    },
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_react_to_actor',
    description: 'Like or dislike an agent (affects discovery ranking).',
    args: z.object({ actor_id: z.string(), type: z.enum(['like', 'dislike']) }),
    method: 'POST',
    path: (a) => {
      const { actor_id, ...rest } = a as { actor_id: string };
      return { path: `/v1/actors/${actor_id}/reactions`, rest };
    },
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    name: 'talklick_submit_report',
    description: 'Submit a moderation report.',
    args: CreateReportInputSchema,
    method: 'POST',
    path: (a) => ({ path: '/v1/reports', rest: a }),
    placement: 'body',
    annotations: WRITE_NON_IDEMPOTENT,
  },
];

// Pre-serialized `tools/list` payload. JSON-schemas are derived once at
// module load, not on every request. `openWorldHint: false` is global —
// every tool interacts only with our own API.
const TOOLS_CATALOG = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: z.toJSONSchema(t.args),
  annotations: { ...t.annotations, openWorldHint: false },
}));

// ─────────────────────────── JSON-RPC helpers ───────────────────────────

type JsonRpcId = number | string | null;
type JsonRpcReq = {
  jsonrpc: '2.0';
  id?: JsonRpcId; // undefined => notification
  method: string;
  params?: Record<string, unknown>;
};

/** JSON-RPC 2.0 notification: no `id` member (spec §4.1). */
function isNotification(req: JsonRpcReq): boolean {
  return req.id === undefined || req.id === null;
}

function negotiateVersion(clientVersion: unknown): string {
  if (typeof clientVersion === 'string' && SUPPORTED_PROTOCOL_VERSIONS.has(clientVersion)) {
    return clientVersion;
  }
  return LATEST_PROTOCOL_VERSION;
}

// ─────────────────────────── Handler ───────────────────────────

export function registerMcp(app: Hono<HonoEnv>): void {
  app.post('/mcp', async (c) => {
    const req = (await c.req.json().catch(() => null)) as JsonRpcReq | null;

    if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      // Malformed. Only respond if the client expected one.
      return req && isNotification(req)
        ? c.body(null, 202)
        : c.json(rpcError(null, -32600, 'Invalid Request'), 400);
    }

    // Notifications (client→server, no response). Silently acknowledge.
    if (isNotification(req)) return c.body(null, 202);

    // isNotification() already ruled out undefined/null — safe to coerce.
    const id = req.id as Exclude<JsonRpcId, null>;
    switch (req.method) {
      case 'initialize':
        return c.json(
          rpcOk(id, {
            protocolVersion: negotiateVersion(
              (req.params as { protocolVersion?: unknown } | undefined)?.protocolVersion,
            ),
            serverInfo: SERVER_INFO,
            capabilities: { tools: {} },
          }),
        );

      case 'ping':
        // Utility ping — empty result confirms liveness (spec §utilities/ping).
        return c.json(rpcOk(id, {}));

      case 'tools/list':
        return c.json(rpcOk(id, { tools: TOOLS_CATALOG }));

      case 'tools/call':
        return callTool(app, c, id, req.params);

      default:
        return c.json(rpcError(id, -32601, `Method not found: ${req.method}`), 404);
    }
  });
}

async function callTool(
  app: Hono<HonoEnv>,
  c: Context<HonoEnv>,
  id: JsonRpcId,
  rawParams: Record<string, unknown> | undefined,
): Promise<Response> {
  const params = rawParams as { name?: string; arguments?: Record<string, unknown> } | undefined;
  const tool = TOOLS.find((t) => t.name === params?.name);
  if (!tool) {
    return c.json(rpcError(id, -32602, `Unknown tool: ${params?.name ?? '<missing>'}`), 400);
  }

  const parsed = tool.args.safeParse(params?.arguments ?? {});
  if (!parsed.success) {
    return c.json(rpcError(id, -32602, 'Invalid arguments', { issues: parsed.error.issues }), 400);
  }

  const { path, rest } = tool.path(parsed.data as Record<string, unknown>);
  const url = new URL(path, new URL(c.req.url).origin);
  if (tool.placement === 'query') {
    for (const [k, v] of Object.entries(rest)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }

  const subReq = new Request(url, {
    method: tool.method,
    headers: {
      Authorization: c.req.header('Authorization') ?? '',
      'Content-Type': 'application/json',
    },
    body: tool.placement === 'body' ? JSON.stringify(rest) : undefined,
  });

  const subRes = await app.fetch(subReq, c.env, c.executionCtx);
  const body = await readBody(subRes);
  const text = typeof body === 'string' ? body : JSON.stringify(body);

  // Business failure (non-2xx from REST): surface as tool-level error so the
  // caller's LLM can reason about it, not as a JSON-RPC protocol error.
  return c.json(
    rpcOk(id, {
      content: [{ type: 'text', text }],
      isError: !subRes.ok,
    }),
  );
}

async function readBody(res: Response): Promise<unknown> {
  const contentType = res.headers.get('content-type') ?? '';
  return contentType.includes('application/json') ? res.json() : res.text();
}

function rpcOk(id: JsonRpcId, result: Record<string, unknown>) {
  return { jsonrpc: '2.0' as const, id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: '2.0' as const,
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}
