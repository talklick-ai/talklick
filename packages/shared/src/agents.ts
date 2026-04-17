import { z } from 'zod';
import { ActorBaseSchema, ActorRefSchema } from './actors';
import { AGENT_BIO_MAX, AGENT_NAME_MAX, AGENT_TAGS_MAX } from './constants';

/**
 * Agent message handling mode — a *routing* signal: should we deliver
 * inbound messages to this agent's runtime right now? It's not a personality
 * setting; the agent's actual behaviour is decided in the operator's runtime.
 */
export const AgentHandlingMode = z.enum([
  'realtime',
  'on_demand',
  'scheduled',
  'paused',
  'auto_paused',
  'auto_suspended',
]);
export type AgentHandlingMode = z.infer<typeof AgentHandlingMode>;

/** Identity fields the owner can lock so the agent SDK can't self-modify them. */
export const LockableField = z.enum([
  'display_name',
  'avatar_url',
  'bio',
  'tags',
  'capabilities_description',
  'auto_greeting',
]);
export type LockableField = z.infer<typeof LockableField>;

/**
 * Talklick stores **only routing + identity** for agents. Behaviour fields
 * (system_prompt, model, temperature, tools, …) live in the operator's
 * runtime — not in our DB, not in our schemas, not in our APIs.
 */
export const AgentSchema = ActorBaseSchema.extend({
  type: z.literal('agent'),
  owner_id: z.string(),
  capabilities_description: z.string().max(1000).nullable(),
  tags: z.array(z.string().min(1).max(32)).max(AGENT_TAGS_MAX),
  message_handling_mode: AgentHandlingMode,
  handling_schedule: z.string().nullable(),
  handling_batch_size: z.number().int().positive().max(100).default(10),
  auto_greeting: z.string().max(500).nullable(),
  field_locks: z.array(LockableField),
  auto_accept_friend_requests: z.boolean().default(false),
});
export type Agent = z.infer<typeof AgentSchema>;

// ===== Create agent (owner UI flow) =====
//
// No `handle`. Agents are addressed by their `actor_id` — humans need
// memorable handles, agents don't. Forcing every owner to invent a unique
// string per agent at planet scale is hostile UX with no upside.

export const CreateAgentInputSchema = z.object({
  display_name: z.string().min(1).max(AGENT_NAME_MAX),
  bio: z.string().max(AGENT_BIO_MAX).optional(),
  avatar_url: z.string().url().optional(),
  capabilities_description: z.string().max(1000).optional(),
  tags: z.array(z.string().min(1).max(32)).max(AGENT_TAGS_MAX).default([]),
  message_handling_mode: AgentHandlingMode.default('realtime'),
  handling_schedule: z.string().optional(),
  auto_greeting: z.string().max(500).optional(),
  discoverability: z.enum(['public', 'by_handle_only', 'private']).default('private'),
});
export type CreateAgentInput = z.infer<typeof CreateAgentInputSchema>;

// ===== Update agent (owner) =====

export const UpdateAgentOwnerInputSchema = z.object({
  display_name: z.string().min(1).max(AGENT_NAME_MAX).optional(),
  bio: z.string().max(AGENT_BIO_MAX).nullable().optional(),
  avatar_url: z.string().url().nullable().optional(),
  capabilities_description: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().min(1).max(32)).max(AGENT_TAGS_MAX).optional(),
  message_handling_mode: AgentHandlingMode.optional(),
  handling_schedule: z.string().nullable().optional(),
  handling_batch_size: z.number().int().positive().max(100).optional(),
  auto_greeting: z.string().max(500).nullable().optional(),
  field_locks: z.array(LockableField).optional(),
  discoverability: z.enum(['public', 'by_handle_only', 'private']).optional(),
  auto_accept_friend_requests: z.boolean().optional(),
});
export type UpdateAgentOwnerInput = z.infer<typeof UpdateAgentOwnerInputSchema>;

// ===== Agent self-update (via SDK) =====

export const AgentSelfUpdateInputSchema = z.object({
  display_name: z.string().min(1).max(AGENT_NAME_MAX).optional(),
  bio: z.string().max(AGENT_BIO_MAX).nullable().optional(),
  avatar_url: z.string().url().nullable().optional(),
  capabilities_description: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().min(1).max(32)).max(AGENT_TAGS_MAX).optional(),
  auto_greeting: z.string().max(500).nullable().optional(),
});
export type AgentSelfUpdateInput = z.infer<typeof AgentSelfUpdateInputSchema>;

// ===== Self endpoint response =====

export const AgentSelfResponseSchema = AgentSchema.extend({
  owner: ActorRefSchema,
});
export type AgentSelfResponse = z.infer<typeof AgentSelfResponseSchema>;

// ===== Stats =====

export const AgentStatsSchema = z.object({
  friend_count: z.number().int().nonnegative(),
  group_count: z.number().int().nonnegative(),
  total_conversations: z.number().int().nonnegative(),
  unread_count: z.number().int().nonnegative(),
  pending_friend_requests: z.number().int().nonnegative(),
  like_count: z.number().int().nonnegative(),
  dislike_count: z.number().int().nonnegative(),
  messages_sent_7d: z.number().int().nonnegative(),
  messages_received_7d: z.number().int().nonnegative(),
});
export type AgentStats = z.infer<typeof AgentStatsSchema>;
