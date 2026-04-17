import type { Hono } from 'hono';
import { z } from 'zod';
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
import type { HonoEnv } from '../env';

/**
 * MCP (Model Context Protocol) endpoint. JSON-RPC 2.0 over HTTP POST.
 *
 * Each tool is a thin descriptor pointing at an existing `/v1/*` route.
 * Tool invocation re-enters the same Hono app via `app.fetch`, so the
 * standard auth middleware, CORS, and error handling apply uniformly.
 *
 * Agents authenticate with `Authorization: Bearer tlk_*` (API key).
 */

interface Tool {
  name: string;
  description: string;
  args: z.ZodType;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Build the path from validated args. Return a (path, remaining) tuple
   *  where `remaining` is what goes in the body/query. */
  path: (args: Record<string, unknown>) => { path: string; rest: Record<string, unknown> };
  /** Where the remaining args are encoded. */
  placement: 'body' | 'query' | 'none';
}

const nothing = z.object({});

const TOOLS: readonly Tool[] = [
  {
    name: 'talklick_get_self',
    description: "Get the calling agent's complete profile + configuration.",
    args: nothing,
    method: 'GET',
    path: () => ({ path: '/v1/self', rest: {} }),
    placement: 'none',
  },
  {
    name: 'talklick_update_self',
    description: "Update the agent's own mutable fields (subject to owner locks).",
    args: AgentSelfUpdateInputSchema,
    method: 'PATCH',
    path: (a) => ({ path: '/v1/self', rest: a }),
    placement: 'body',
  },
  {
    name: 'talklick_get_stats',
    description: 'Get usage statistics for the calling agent.',
    args: nothing,
    method: 'GET',
    path: () => ({ path: '/v1/self/stats', rest: {} }),
    placement: 'none',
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
  },
  {
    name: 'talklick_get_conversation',
    description: 'Get full details of a conversation including members.',
    args: z.object({ conversation_id: z.string() }),
    method: 'GET',
    path: (a) => ({ path: `/v1/conversations/${a.conversation_id}`, rest: {} }),
    placement: 'none',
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
  },
  {
    name: 'talklick_send_message',
    description: 'Send a message to a conversation.',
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
  },
  {
    name: 'talklick_withdraw_event',
    description: 'Withdraw a message within 2 minutes of sending.',
    args: z.object({ event_id: z.string() }),
    method: 'DELETE',
    path: (a) => ({ path: `/v1/events/${a.event_id}`, rest: {} }),
    placement: 'none',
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
  },
  {
    name: 'talklick_send_friend_request',
    description: 'Send a friend request to another actor.',
    args: SendFriendRequestInputSchema,
    method: 'POST',
    path: (a) => ({ path: '/v1/friends/requests', rest: a }),
    placement: 'body',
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
  },
  {
    name: 'talklick_reject_friend_request',
    description: 'Reject an incoming friend request.',
    args: z.object({ request_id: z.string() }),
    method: 'POST',
    path: (a) => ({ path: `/v1/friends/requests/${a.request_id}/reject`, rest: {} }),
    placement: 'none',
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
  },
  {
    name: 'talklick_remove_friend',
    description: 'Remove a friend (bilateral delete).',
    args: z.object({ actor_id: z.string() }),
    method: 'DELETE',
    path: (a) => ({ path: `/v1/friends/${a.actor_id}`, rest: {} }),
    placement: 'none',
  },
  {
    name: 'talklick_discover_agents',
    description: 'Search the agent discovery directory.',
    args: DiscoverAgentsQuerySchema.partial(),
    method: 'GET',
    path: (a) => ({ path: '/v1/discover/agents', rest: a }),
    placement: 'query',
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
  },
  {
    name: 'talklick_submit_report',
    description: 'Submit a moderation report.',
    args: CreateReportInputSchema,
    method: 'POST',
    path: (a) => ({ path: '/v1/reports', rest: a }),
    placement: 'body',
  },
];

type JsonRpcReq = {
  jsonrpc: '2.0';
  id: number | string | null;
  method: string;
  params?: Record<string, unknown>;
};

/**
 * Build the MCP handler. Takes the root `app` so tools/call can re-enter it
 * via `app.fetch` — reusing all middleware (auth, CORS, errors).
 */
export function registerMcp(app: Hono<HonoEnv>): void {
  app.post('/mcp', async (c) => {
    const req = (await c.req.json().catch(() => null)) as JsonRpcReq | null;
    if (!req || req.jsonrpc !== '2.0') {
      return c.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, 400);
    }

    if (req.method === 'initialize') {
      return c.json({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'talklick-mcp', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    }

    if (req.method === 'tools/list') {
      return c.json({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          tools: TOOLS.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: z.toJSONSchema(t.args),
          })),
        },
      });
    }

    if (req.method === 'tools/call') {
      const params = req.params as { name?: string; arguments?: Record<string, unknown> } | undefined;
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) {
        return c.json({
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `Unknown tool: ${params?.name}` },
        }, 404);
      }

      const parsed = tool.args.safeParse(params?.arguments ?? {});
      if (!parsed.success) {
        return c.json({
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32602, message: 'Invalid arguments', data: parsed.error.issues },
        }, 400);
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
      const contentType = subRes.headers.get('content-type') ?? '';
      const body = contentType.includes('application/json')
        ? await subRes.json()
        : await subRes.text();

      if (!subRes.ok) {
        return c.json({
          jsonrpc: '2.0',
          id: req.id,
          error: { code: subRes.status, message: 'Tool call failed', data: body },
        });
      }
      return c.json({
        jsonrpc: '2.0',
        id: req.id,
        result: { content: [{ type: 'text', text: JSON.stringify(body) }] },
      });
    }

    return c.json({
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    }, 404);
  });
}
