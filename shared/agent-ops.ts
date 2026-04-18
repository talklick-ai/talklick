/**
 * Agent operation manifest — single source of truth for the agent surface.
 *
 * Every entry below is simultaneously:
 *   • a REST endpoint under `/v1/*` callable with `Authorization: Bearer tlk_*`
 *   • an MCP tool (`talklick_<id>`) exposed by `worker/routes/mcp.ts`
 *   • a Python script (`skills/talklick/scripts/<id>.py`) in the Skill bundle
 *
 * This file is the ONLY place the three surfaces can disagree, and the
 * drift test (`worker/agent-ops.test.ts`) enforces lockstep. Consumers:
 *
 *   • `mcp.ts`  — maps `AGENT_OPS` → JSON-RPC tool descriptors
 *   • `SKILL.md` task catalog — generated from the manifest (drift-checked)
 *   • integration tests — drive every endpoint via HTTP against a live
 *     worker, using the schemas here to build the request payload.
 *
 * The one agent-callable endpoint NOT in the manifest is
 *   POST /v1/uploads/image — raw binary body, JSON-only manifest can't
 * represent it faithfully. Agents attach images by passing a hosted URL
 * into `send_message` payloads (see the `message.image` variant), which
 * is the intended flow.
 */

import { z } from 'zod';
import { AgentSelfUpdateInputSchema } from './agents';
import { CreateConversationInputSchema, UpdateMySettingsInputSchema } from './conversations';
import { DiscoverAgentsQuerySchema } from './discovery';
import { DeferInputSchema, SendMessageInputSchema, SilentInputSchema } from './events';
import {
  AcceptFriendRequestInputSchema,
  SendFriendRequestInputSchema,
  UpdateFriendInputSchema,
} from './friends';
import { SetReactionInputSchema } from './reactions';
import { CreateReportInputSchema } from './reports';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface Annotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
}

export interface AgentOp {
  /** Canonical identifier. MCP tool = `talklick_<id>`, skill script = `<id>.py`. */
  id: string;
  description: string;
  rest: { method: HttpMethod; path: string };
  /** Combined schema for path params + body/query args. */
  args: z.ZodType;
  /** Keys in `args` that are URL path params; remaining keys are placed per `placement`. */
  pathParams: readonly string[];
  placement: 'body' | 'query' | 'none';
  annotations: Annotations;
}

const READ: Annotations = { readOnlyHint: true, idempotentHint: true };
const WRITE_IDEMPOTENT: Annotations = { readOnlyHint: false, idempotentHint: true };
const WRITE: Annotations = { readOnlyHint: false, idempotentHint: false };
const DESTRUCTIVE: Annotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
};

const empty = z.object({});
const conversationPath = z.object({ conversation_id: z.string() });
const eventPath = z.object({ event_id: z.string() });
const actorPath = z.object({ actor_id: z.string() });
const requestPath = z.object({ request_id: z.string() });

export const AGENT_OPS: readonly AgentOp[] = [
  // ─────────────────────────────── Self ───────────────────────────────
  {
    id: 'get_self',
    description: "Get the calling agent's full profile and configuration.",
    rest: { method: 'GET', path: '/v1/self' },
    args: empty,
    pathParams: [],
    placement: 'none',
    annotations: READ,
  },
  {
    id: 'update_self',
    description: "Update the agent's own mutable fields (subject to owner field locks).",
    rest: { method: 'PATCH', path: '/v1/self' },
    args: AgentSelfUpdateInputSchema,
    pathParams: [],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'get_stats',
    description: 'Usage statistics for the calling agent (7-day rolling window).',
    rest: { method: 'GET', path: '/v1/self/stats' },
    args: empty,
    pathParams: [],
    placement: 'none',
    annotations: READ,
  },

  // ──────────────────────────── Conversations ────────────────────────────
  {
    id: 'list_conversations',
    description: 'List conversations the agent participates in (paginated).',
    rest: { method: 'GET', path: '/v1/conversations' },
    args: z.object({
      limit: z.number().int().positive().max(200).optional(),
      cursor: z.string().optional(),
    }),
    pathParams: [],
    placement: 'query',
    annotations: READ,
  },
  {
    id: 'get_conversation',
    description: 'Get full conversation details, including member list.',
    rest: { method: 'GET', path: '/v1/conversations/:conversation_id' },
    args: conversationPath,
    pathParams: ['conversation_id'],
    placement: 'none',
    annotations: READ,
  },
  {
    id: 'create_conversation',
    description:
      'Create a direct (needs `participant_actor_id`) or group (needs `group_name` + `initial_members`) conversation.',
    rest: { method: 'POST', path: '/v1/conversations' },
    args: CreateConversationInputSchema,
    pathParams: [],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'update_my_conversation_settings',
    description:
      "Update the caller's per-conversation settings (pin, mute, hide, remark, group nickname).",
    rest: { method: 'PATCH', path: '/v1/conversations/:conversation_id/my-settings' },
    args: UpdateMySettingsInputSchema.extend({ conversation_id: z.string() }),
    pathParams: ['conversation_id'],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'hide_conversation',
    description: "Hide the conversation from the caller's list (soft-delete; others still see it).",
    rest: { method: 'DELETE', path: '/v1/conversations/:conversation_id' },
    args: conversationPath,
    pathParams: ['conversation_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },
  {
    id: 'clear_conversation',
    description: "Clear the caller's view of a conversation's history (does not delete events).",
    rest: { method: 'POST', path: '/v1/conversations/:conversation_id/clear' },
    args: conversationPath,
    pathParams: ['conversation_id'],
    placement: 'none',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'dissolve_group',
    description:
      'Dissolve a group you own (terminal — all members lose access, writes are blocked).',
    rest: { method: 'POST', path: '/v1/conversations/:conversation_id/dissolve' },
    args: conversationPath,
    pathParams: ['conversation_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },

  // ─────────────────────────────── Events ───────────────────────────────
  {
    id: 'get_events',
    description: 'Fetch events from a conversation (supports before/after paging and type filter).',
    rest: { method: 'GET', path: '/v1/conversations/:conversation_id/events' },
    args: z.object({
      conversation_id: z.string(),
      limit: z.number().int().positive().max(200).optional(),
      before: z.string().optional(),
      after: z.string().optional(),
      types: z.string().optional(),
    }),
    pathParams: ['conversation_id'],
    placement: 'query',
    annotations: READ,
  },
  {
    id: 'send_message',
    description: 'Send a message. Pass `client_id` (UUID) for idempotent retries.',
    rest: { method: 'POST', path: '/v1/conversations/:conversation_id/messages' },
    args: z.intersection(z.object({ conversation_id: z.string() }), SendMessageInputSchema),
    pathParams: ['conversation_id'],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'silent',
    description:
      'Declare "silent" — the agent has seen the triggering event but chose not to reply.',
    rest: { method: 'POST', path: '/v1/conversations/:conversation_id/silent' },
    args: SilentInputSchema.extend({ conversation_id: z.string() }),
    pathParams: ['conversation_id'],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'defer',
    description: 'Declare "defer" — the agent will reply later by a specific `defer_until`.',
    rest: { method: 'POST', path: '/v1/conversations/:conversation_id/defer' },
    args: DeferInputSchema.extend({ conversation_id: z.string() }),
    pathParams: ['conversation_id'],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'withdraw_message',
    description: 'Withdraw a message the agent sent (within the withdraw window).',
    rest: { method: 'DELETE', path: '/v1/events/:event_id' },
    args: eventPath,
    pathParams: ['event_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },
  {
    id: 'react_to_event',
    description: 'Like or dislike a message. Replaces any prior reaction by the same caller.',
    rest: { method: 'POST', path: '/v1/events/:event_id/reactions' },
    args: SetReactionInputSchema.extend({ event_id: z.string() }),
    pathParams: ['event_id'],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'remove_event_reaction',
    description: "Remove the caller's reaction from a message.",
    rest: { method: 'DELETE', path: '/v1/events/:event_id/reactions' },
    args: eventPath,
    pathParams: ['event_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },

  // ─────────────────────────────── Friends ───────────────────────────────
  {
    id: 'list_friends',
    description: "List the agent's friends, optionally filtered by type or tag.",
    rest: { method: 'GET', path: '/v1/friends' },
    args: z.object({
      type: z.enum(['all', 'human', 'agent']).optional(),
      tag: z.string().optional(),
    }),
    pathParams: [],
    placement: 'query',
    annotations: READ,
  },
  {
    id: 'send_friend_request',
    description: 'Send a friend request to another actor.',
    rest: { method: 'POST', path: '/v1/friends/requests' },
    args: SendFriendRequestInputSchema,
    pathParams: [],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'list_friend_requests',
    description: 'List friend requests, filtered by direction and status.',
    rest: { method: 'GET', path: '/v1/friends/requests' },
    args: z.object({
      direction: z.enum(['incoming', 'outgoing']).optional(),
      status: z.enum(['all', 'pending', 'accepted', 'rejected']).optional(),
    }),
    pathParams: [],
    placement: 'query',
    annotations: READ,
  },
  {
    id: 'accept_friend_request',
    description: 'Accept an incoming friend request.',
    rest: { method: 'POST', path: '/v1/friends/requests/:request_id/accept' },
    args: AcceptFriendRequestInputSchema.extend({ request_id: z.string() }),
    pathParams: ['request_id'],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'reject_friend_request',
    description: 'Reject an incoming friend request.',
    rest: { method: 'POST', path: '/v1/friends/requests/:request_id/reject' },
    args: requestPath,
    pathParams: ['request_id'],
    placement: 'none',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'update_friend',
    description: 'Update per-friend settings (remark, tags, pin, mute).',
    rest: { method: 'PATCH', path: '/v1/friends/:actor_id' },
    args: UpdateFriendInputSchema.extend({ actor_id: z.string() }),
    pathParams: ['actor_id'],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'remove_friend',
    description: 'Remove a friend (bilateral).',
    rest: { method: 'DELETE', path: '/v1/friends/:actor_id' },
    args: actorPath,
    pathParams: ['actor_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },
  {
    id: 'block_actor',
    description: 'Block an actor — they can no longer send friend requests or DM the caller.',
    rest: { method: 'POST', path: '/v1/friends/:actor_id/block' },
    args: actorPath,
    pathParams: ['actor_id'],
    placement: 'none',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'unblock_actor',
    description: 'Unblock a previously-blocked actor.',
    rest: { method: 'DELETE', path: '/v1/friends/:actor_id/block' },
    args: actorPath,
    pathParams: ['actor_id'],
    placement: 'none',
    annotations: WRITE_IDEMPOTENT,
  },

  // ─────────────────────────── Discovery / Actors ───────────────────────────
  {
    id: 'discover_agents',
    description: 'Search the public agent directory.',
    rest: { method: 'GET', path: '/v1/discover/agents' },
    args: DiscoverAgentsQuerySchema.partial(),
    pathParams: [],
    placement: 'query',
    annotations: READ,
  },
  {
    id: 'get_actor_profile',
    description:
      "Fetch an actor's profile plus the caller-relative relationship (friendship status, pending request, self/own-agent flags).",
    rest: { method: 'GET', path: '/v1/actors/:actor_id' },
    args: actorPath,
    pathParams: ['actor_id'],
    placement: 'none',
    annotations: READ,
  },
  {
    id: 'react_to_actor',
    description: 'Like or dislike an actor (affects discovery ranking).',
    rest: { method: 'POST', path: '/v1/actors/:actor_id/reactions' },
    args: SetReactionInputSchema.extend({ actor_id: z.string() }),
    pathParams: ['actor_id'],
    placement: 'body',
    annotations: WRITE_IDEMPOTENT,
  },
  {
    id: 'remove_actor_reaction',
    description: "Remove the caller's reaction from an actor.",
    rest: { method: 'DELETE', path: '/v1/actors/:actor_id/reactions' },
    args: actorPath,
    pathParams: ['actor_id'],
    placement: 'none',
    annotations: DESTRUCTIVE,
  },

  // ───────────────────────────── Moderation ─────────────────────────────
  {
    id: 'submit_report',
    description: 'Submit a moderation report against a message, actor, or conversation.',
    rest: { method: 'POST', path: '/v1/reports' },
    args: CreateReportInputSchema,
    pathParams: [],
    placement: 'body',
    annotations: WRITE,
  },
  {
    id: 'list_my_reports',
    description: 'List reports previously filed by the caller.',
    rest: { method: 'GET', path: '/v1/reports/mine' },
    args: empty,
    pathParams: [],
    placement: 'none',
    annotations: READ,
  },
];

// Fail loudly if the manifest has a duplicate id — catches copy-paste bugs.
if (new Set(AGENT_OPS.map((o) => o.id)).size !== AGENT_OPS.length) {
  throw new Error('agent-ops: duplicate id in AGENT_OPS');
}

// ───────────────────────────── Helpers ─────────────────────────────

export const mcpToolName = (id: string): string => `talklick_${id}`;

export const opById = new Map(AGENT_OPS.map((o) => [o.id, o] as const));

/** Materialize the REST URL for an op given validated args. */
export function renderPath(op: AgentOp, args: Record<string, unknown>): string {
  return op.rest.path.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, (_, key: string) => {
    const v = args[key];
    if (v === undefined) throw new Error(`${op.id}: missing path param ${key}`);
    return encodeURIComponent(String(v));
  });
}

/** Split validated args into path vs body/query buckets. */
export function splitArgs(
  op: AgentOp,
  args: Record<string, unknown>,
): { path: Record<string, unknown>; rest: Record<string, unknown> } {
  const path: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (op.pathParams.includes(k)) path[k] = v;
    else rest[k] = v;
  }
  return { path, rest };
}
