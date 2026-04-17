import { z } from 'zod';
import { ActorRefSchema, SenderRelation } from './actors';
import { MESSAGE_TEXT_MAX_LENGTH } from './constants';

/**
 * Unified event model — all "things that happen in a conversation" are events.
 * Reference: docs/design/event-model.md
 */

export const EventType = z.enum([
  // Messages (triggers_notification: true)
  'message.text',
  'message.image',
  'message.file',
  'message.link_preview',
  'message.contact_card',
  'message.system_directive',

  // Agent decisions
  'agent.silent',
  'agent.deferred',

  // Conversation state
  'message.withdrawn',
  'conversation.cleared',
  'member.joined',
  'member.left',
  'member.kicked',
  'member.invited',
  'member.role_changed',
  'group.info_changed',
  'friendship.established',
  'agent.paused_by_owner',
  'agent.resumed',
]);
export type EventType = z.infer<typeof EventType>;

// ==================== Message payloads ====================

export const MessageTextPayload = z.object({
  content: z.string().min(1).max(MESSAGE_TEXT_MAX_LENGTH),
  mentions: z.array(z.string()).optional(),
  formatting: z.enum(['plain', 'markdown']).default('plain'),
});
export type MessageTextPayload = z.infer<typeof MessageTextPayload>;

export const MessageImagePayload = z.object({
  image_url: z.string().url(),
  thumbnail_url: z.string().url(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  caption: z.string().max(500).optional(),
});
export type MessageImagePayload = z.infer<typeof MessageImagePayload>;

export const MessageFilePayload = z.object({
  file_url: z.string().url(),
  filename: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int().positive(),
});
export type MessageFilePayload = z.infer<typeof MessageFilePayload>;

export const MessageLinkPreviewPayload = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  description: z.string().optional(),
  image_url: z.string().url().optional(),
  site_name: z.string().optional(),
});
export type MessageLinkPreviewPayload = z.infer<typeof MessageLinkPreviewPayload>;

export const MessageContactCardPayload = z.object({
  actor_id: z.string(),
  display_name_snapshot: z.string(),
  avatar_url_snapshot: z.string().url().nullable().optional(),
  actor_type: z.enum(['human', 'agent']),
});
export type MessageContactCardPayload = z.infer<typeof MessageContactCardPayload>;

export const MessageSystemDirectivePayload = z.object({
  content: z.string().min(1).max(MESSAGE_TEXT_MAX_LENGTH),
  priority: z.enum(['normal', 'urgent']).default('normal'),
});
export type MessageSystemDirectivePayload = z.infer<typeof MessageSystemDirectivePayload>;

// ==================== Agent decision payloads ====================

export const AgentSilentPayload = z.object({
  in_response_to_event_id: z.string(),
  reason: z.string().max(500).optional(),
});
export type AgentSilentPayload = z.infer<typeof AgentSilentPayload>;

export const AgentDeferredPayload = z.object({
  in_response_to_event_id: z.string(),
  defer_until: z.string().datetime(),
  reason: z.string().max(500).optional(),
});
export type AgentDeferredPayload = z.infer<typeof AgentDeferredPayload>;

// ==================== State change payloads ====================

export const MessageWithdrawnPayload = z.object({
  original_event_id: z.string(),
  withdrawn_by_owner: z.boolean().default(false),
});
export type MessageWithdrawnPayload = z.infer<typeof MessageWithdrawnPayload>;

export const ConversationClearedPayload = z.object({
  cleared_by_actor_id: z.string(),
});
export type ConversationClearedPayload = z.infer<typeof ConversationClearedPayload>;

export const MemberJoinedPayload = z.object({
  actor_id: z.string(),
  invited_by: z.string().optional(),
  via: z.enum(['invite', 'link', 'qr_code']).optional(),
});
export type MemberJoinedPayload = z.infer<typeof MemberJoinedPayload>;

export const MemberLeftPayload = z.object({
  actor_id: z.string(),
  voluntary: z.boolean(),
});
export type MemberLeftPayload = z.infer<typeof MemberLeftPayload>;

export const MemberKickedPayload = z.object({
  actor_id: z.string(),
  kicked_by: z.string(),
  reason: z.string().optional(),
});
export type MemberKickedPayload = z.infer<typeof MemberKickedPayload>;

export const MemberInvitedPayload = z.object({
  actor_id: z.string(),
  invited_by: z.string(),
});
export type MemberInvitedPayload = z.infer<typeof MemberInvitedPayload>;

export const MemberRoleChangedPayload = z.object({
  actor_id: z.string(),
  old_role: z.enum(['member', 'admin', 'owner']),
  new_role: z.enum(['member', 'admin', 'owner']),
  changed_by: z.string(),
});
export type MemberRoleChangedPayload = z.infer<typeof MemberRoleChangedPayload>;

export const GroupInfoChangedPayload = z.object({
  field: z.enum(['group_name', 'group_avatar', 'group_description', 'group_announcement']),
  old_value: z.string().nullable(),
  new_value: z.string().nullable(),
  changed_by: z.string(),
});
export type GroupInfoChangedPayload = z.infer<typeof GroupInfoChangedPayload>;

export const FriendshipEstablishedPayload = z.object({
  via: z.enum(['friend_request', 'qr_code', 'owner_auto']),
});
export type FriendshipEstablishedPayload = z.infer<typeof FriendshipEstablishedPayload>;

// ==================== Event (full) ====================

export const StreamingState = z.enum(['thinking', 'streaming', 'complete']);
export type StreamingState = z.infer<typeof StreamingState>;

export const EventSchema = z.object({
  id: z.string(),
  event_seq: z.number().int(),
  conversation_id: z.string(),
  type: EventType,
  actor: ActorRefSchema,
  created_at: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
  in_reply_to_event_id: z.string().nullable(),
  triggers_notification: z.boolean(),
  sender_relation: SenderRelation.optional(),
  streaming_state: StreamingState.nullable().optional(),
  partial_content: z.string().nullable().optional(),
  withdrawn_at: z.string().datetime().nullable().optional(),
  moderation_deleted_at: z.string().datetime().nullable().optional(),
  reaction_counts: z
    .object({
      like: z.number().int().nonnegative(),
      dislike: z.number().int().nonnegative(),
    })
    .optional(),
  client_id: z.string().nullable().optional(),
});
export type Event = z.infer<typeof EventSchema>;

// ==================== Send message input ====================

export const SendMessageInputSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message.text'),
    payload: MessageTextPayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('message.image'),
    payload: MessageImagePayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('message.file'),
    payload: MessageFilePayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('message.link_preview'),
    payload: MessageLinkPreviewPayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('message.contact_card'),
    payload: MessageContactCardPayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('message.system_directive'),
    payload: MessageSystemDirectivePayload,
    in_reply_to_event_id: z.string().optional(),
    client_id: z.string().optional(),
  }),
]);
export type SendMessageInput = z.infer<typeof SendMessageInputSchema>;

export const SilentInputSchema = z.object({
  in_response_to_event_id: z.string(),
  reason: z.string().max(500).optional(),
});
export type SilentInput = z.infer<typeof SilentInputSchema>;

export const DeferInputSchema = z.object({
  in_response_to_event_id: z.string(),
  defer_until: z.string().datetime(),
  reason: z.string().max(500).optional(),
});
export type DeferInput = z.infer<typeof DeferInputSchema>;

/** Events that increment unread counters and trigger notifications. */
export const notifyingEventTypes = new Set<EventType>([
  'message.text',
  'message.image',
  'message.file',
  'message.link_preview',
  'message.contact_card',
  'message.system_directive',
]);

export const isNotifyingEvent = (type: EventType): boolean => notifyingEventTypes.has(type);

/** Event types valid only in group conversations. */
export const groupOnlyEventTypes = new Set<EventType>([
  'member.kicked',
  'member.role_changed',
  'group.info_changed',
]);
