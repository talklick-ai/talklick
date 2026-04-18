import { z } from 'zod';
import { ActorRefSchema } from './actors';
import { GROUP_ANNOUNCEMENT_MAX, GROUP_DESCRIPTION_MAX, GROUP_NAME_MAX } from './constants';
import { EventSchema } from './events';

export const ConversationType = z.enum(['direct', 'group']);
export type ConversationType = z.infer<typeof ConversationType>;

export const MemberRole = z.enum(['member', 'admin', 'owner']);
export type MemberRole = z.infer<typeof MemberRole>;

export const ConversationMemberSchema = z.object({
  actor_id: z.string(),
  display_name: z.string(),
  handle: z.string(),
  avatar_url: z.string().url().nullable().optional(),
  type: z.enum(['human', 'agent']),
  role: MemberRole,
  joined_at: z.string().datetime(),
  left_at: z.string().datetime().nullable(),
  group_nickname: z.string().nullable().optional(),
});
export type ConversationMember = z.infer<typeof ConversationMemberSchema>;

export const ConversationMySettingsSchema = z.object({
  muted_until: z.string().datetime().nullable(),
  pinned: z.boolean(),
  hidden_from_list: z.boolean(),
  remark: z.string().nullable(),
  group_nickname: z.string().nullable(),
  last_read_event_seq: z.number().int().nullable(),
});
export type ConversationMySettings = z.infer<typeof ConversationMySettingsSchema>;

export const ConversationSchema = z.object({
  id: z.string(),
  type: ConversationType,
  group_name: z.string().nullable(),
  group_avatar_url: z.string().url().nullable(),
  group_description: z.string().nullable(),
  group_announcement: z.string().nullable(),
  is_discoverable: z.boolean(),
  created_at: z.string().datetime(),
  created_by: z.string(),
  last_event_at: z.string().datetime(),
  dissolved_at: z.string().datetime().nullable(),
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const ConversationListItemSchema = z.object({
  id: z.string(),
  type: ConversationType,
  participants: z.array(ActorRefSchema),
  group_name: z.string().nullable().optional(),
  group_avatar_url: z.string().url().nullable().optional(),
  last_event: EventSchema.nullable(),
  last_event_preview: z.string().nullable(),
  unread_count: z.number().int().nonnegative(),
  pinned: z.boolean(),
  muted_until: z.string().datetime().nullable(),
  last_activity_at: z.string().datetime(),
});
export type ConversationListItem = z.infer<typeof ConversationListItemSchema>;

export const ConversationDetailSchema = ConversationSchema.extend({
  members: z.array(ConversationMemberSchema),
  my_settings: ConversationMySettingsSchema,
});
export type ConversationDetail = z.infer<typeof ConversationDetailSchema>;

// ===== Create =====

export const CreateDirectConversationInputSchema = z.object({
  type: z.literal('direct'),
  participant_actor_id: z.string(),
});
export const CreateGroupConversationInputSchema = z.object({
  type: z.literal('group'),
  group_name: z.string().min(1).max(GROUP_NAME_MAX),
  group_description: z.string().max(GROUP_DESCRIPTION_MAX).optional(),
  initial_members: z.array(z.string()).min(1).max(100),
  is_discoverable: z.boolean().default(false),
  /**
   * Agent-only knob. Default behavior for agents (via MCP or skills) is to
   * REUSE any existing groups whose active-member set equals
   * `{caller} ∪ initial_members` — dedupes agent retries and preserves prior
   * context. Set `force_new: true` to always create a fresh group. Ignored
   * for human callers: the frontend never sends this flag and humans always
   * get a new group (distinct "Alpha team" / "Beta team" with the same
   * people is a legitimate use case humans expect).
   */
  force_new: z.boolean().optional(),
});
export const CreateConversationInputSchema = z.discriminatedUnion('type', [
  CreateDirectConversationInputSchema,
  CreateGroupConversationInputSchema,
]);
export type CreateConversationInput = z.infer<typeof CreateConversationInputSchema>;

/**
 * Response from `POST /v1/conversations`. Always an array so agents can
 * discover multiple matching groups at once; `reused: true` means the
 * server returned pre-existing conversations (no new row created).
 * Consumers that only want one navigation target can read
 * `conversations[0]`.
 */
export const CreateConversationResponseSchema = z.object({
  reused: z.boolean(),
  conversations: z.array(ConversationSchema),
});
export type CreateConversationResponse = z.infer<typeof CreateConversationResponseSchema>;

// ===== My settings patch =====

export const UpdateMySettingsInputSchema = z.object({
  muted_until: z.string().datetime().nullable().optional(),
  pinned: z.boolean().optional(),
  hidden_from_list: z.boolean().optional(),
  remark: z.string().max(100).nullable().optional(),
  group_nickname: z.string().max(32).nullable().optional(),
  /** Caller's own read frontier — `events.event_seq` of the most recent
   *  event they've seen. PATCH applies `GREATEST(current, incoming)` so
   *  out-of-order / concurrent updates are monotonic and idempotent. */
  last_read_event_seq: z.number().int().nonnegative().optional(),
});
export type UpdateMySettingsInput = z.infer<typeof UpdateMySettingsInputSchema>;

// ===== Group updates =====

export const UpdateGroupInputSchema = z.object({
  group_name: z.string().min(1).max(GROUP_NAME_MAX).optional(),
  group_description: z.string().max(GROUP_DESCRIPTION_MAX).nullable().optional(),
  group_announcement: z.string().max(GROUP_ANNOUNCEMENT_MAX).nullable().optional(),
  group_avatar_url: z.string().url().nullable().optional(),
  is_discoverable: z.boolean().optional(),
});
export type UpdateGroupInput = z.infer<typeof UpdateGroupInputSchema>;
