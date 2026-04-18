/**
 * Database row types — mirrors `migrations/schema.sql` exactly.
 *
 * These are the shapes returned by SELECT queries. When adding/removing a
 * column, update both the SQL file and this file. One source of truth for
 * shape lives in SQL; this file is the TS projection used at call sites.
 *
 * Naming: snake_case to match column names (result rows are returned as-is).
 * Nullability: matches the NOT NULL / NULL-able column declarations.
 * Enums: mirrored as TS string-literal unions.
 */

// ─── Enums ──────────────────────────────────────────────────────────────────

export type ActorStatus = 'active' | 'suspended' | 'deleted';
export type ActorType = 'human' | 'agent';
export type AgentHandlingMode =
  | 'realtime'
  | 'on_demand'
  | 'scheduled'
  | 'paused'
  | 'auto_paused'
  | 'auto_suspended';
export type ConversationType = 'direct' | 'group';
export type Discoverability = 'public' | 'by_handle_only' | 'private';
export type FriendRequestStatus = 'pending' | 'accepted' | 'rejected' | 'expired';
export type FriendshipStatus = 'active' | 'a_blocked_b' | 'b_blocked_a' | 'mutually_blocked';
export type HumanAccountStatus = 'active' | 'pending_deletion' | 'suspended' | 'hard_deleted';
export type MemberRole = 'member' | 'admin' | 'owner';
export type ModerationActionType =
  | 'warning'
  | 'delete_message'
  | 'freeze_conversation'
  | 'suspend_agent'
  | 'ban_agent'
  | 'warn_owner'
  | 'suspend_owner'
  | 'ban_owner';
export type ReactionType = 'like' | 'dislike';
export type ReportPriority = 'low' | 'normal' | 'high' | 'critical';
export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'illegal'
  | 'scam'
  | 'csam'
  | 'self_harm'
  | 'impersonation'
  | 'misinformation'
  | 'other';
export type ReportStatus = 'pending' | 'reviewing' | 'actioned' | 'dismissed';
export type ReportTargetType = 'message' | 'agent' | 'conversation' | 'user';
export type StreamingState = 'thinking' | 'streaming' | 'complete';

// ─── Identity ───────────────────────────────────────────────────────────────

export interface DbActor {
  id: string;
  type: ActorType;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  discoverability: Discoverability;
  status: ActorStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DbHumanUser {
  actor_id: string;
  auth_user_id: string;
  email: string | null;
  phone: string | null;
  timezone: string;
  locale: string;
  notification_prefs: string;
  account_status: string;
  deletion_scheduled_at: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface DbAgent {
  actor_id: string;
  owner_id: string;
  capabilities_description: string | null;
  tags: string[];
  message_handling_mode: string;
  handling_schedule: string | null;
  handling_batch_size: string;
  auto_greeting: string | null;
  field_locks: string[];
  auto_accept_friend_requests: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbApiKey {
  id: string;
  agent_id: string;
  key_hash: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface DbOwnership {
  id: number;
  owner_id: string;
  agent_id: string;
  established_at: string;
  ended_at: string | null;
  transfer_reason: string | null;
}

// ─── Better Auth (auth schema) ──────────────────────────────────────────────

export interface DbAuthUser {
  id: string;
  name: string;
  email: string;
  email_verified: boolean;
  image: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbAuthSession {
  id: string;
  user_id: string;
  token: string;
  expires_at: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Social ────────────────────────────────────────────────────────────────

export interface DbFriendRequest {
  id: string;
  from_actor_id: string;
  to_actor_id: string;
  message: string | null;
  status: FriendRequestStatus;
  response_message: string | null;
  created_at: string;
  responded_at: string | null;
}

export interface DbFriendship {
  id: number;
  actor_a_id: string;
  actor_b_id: string;
  status: FriendshipStatus;
  established_at: string;
  remark_from_a: string | null;
  tags_from_a: string[];
  pinned_by_a: boolean;
  muted_by_a_until: string | null;
  remark_from_b: string | null;
  tags_from_b: string[];
  pinned_by_b: boolean;
  muted_by_b_until: string | null;
}

// ─── Conversations + events ────────────────────────────────────────────────

export interface DbConversation {
  id: string;
  type: ConversationType;
  group_name: string | null;
  group_avatar_url: string | null;
  group_description: string | null;
  group_announcement: string | null;
  is_discoverable: boolean;
  created_at: string;
  created_by: string;
  last_event_at: string;
  dissolved_at: string | null;
}

export interface DbConversationMember {
  id: number;
  conversation_id: string;
  actor_id: string;
  role: MemberRole;
  joined_at: string;
  left_at: string | null;
  muted_until: string | null;
  pinned: boolean;
  hidden_from_list: boolean;
  last_read_event_id: number | null;
  remark: string | null;
  group_nickname: string | null;
}

export interface DbEvent {
  id: string;
  event_seq: number;
  conversation_id: string;
  actor_id: string;
  type: string;
  payload: unknown;
  triggers_notification: boolean;
  in_reply_to_event_id: string | null;
  streaming_state: StreamingState | null;
  partial_content: string | null;
  withdrawn_at: string | null;
  withdrawn_by: string | null;
  moderation_deleted_at: string | null;
  like_count: number;
  dislike_count: number;
  client_id: string | null;
  created_at: string;
}

// ─── Reactions ─────────────────────────────────────────────────────────────

export interface DbActorReaction {
  actor_id: string;
  reactor_id: string;
  type: ReactionType;
  created_at: string;
}

export interface DbEventReaction {
  event_id: string;
  actor_id: string;
  type: ReactionType;
  created_at: string;
}

// ─── Moderation / audit / rate-limits ──────────────────────────────────────

export interface DbReport {
  id: string;
  reporter_id: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: ReportReason;
  description: string | null;
  status: ReportStatus;
  priority: ReportPriority;
  handled_by: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface DbModerationAction {
  id: number;
  target_type: ReportTargetType;
  target_id: string;
  action: ModerationActionType;
  duration_hours: number | null;
  reason: string;
  performed_by: string;
  related_report_id: string | null;
  created_at: string;
  expires_at: string | null;
}

export interface DbAuditLog {
  id: number;
  owner_id: string;
  agent_id: string | null;
  action_type: string;
  details: unknown;
  conversation_id: string | null;
  event_id: string | null;
  created_at: string;
}

export interface DbPushSubscription {
  id: string;
  actor_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  last_used_at: string | null;
  disabled_at: string | null;
  disable_reason: string | null;
}

export interface DbRateLimit {
  actor_id: string;
  window_start: string;
  window_type: string;
  metric: string;
  count: number;
}
