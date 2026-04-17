import { pgEnum } from 'drizzle-orm/pg-core';

export const actorTypeEnum = pgEnum('actor_type', ['human', 'agent']);
export const actorStatusEnum = pgEnum('actor_status', ['active', 'suspended', 'deleted']);
export const discoverabilityEnum = pgEnum('discoverability', [
  'public',
  'by_handle_only',
  'private',
]);

export const humanAccountStatusEnum = pgEnum('human_account_status', [
  'active',
  'pending_deletion',
  'suspended',
  'hard_deleted',
]);

export const agentHandlingModeEnum = pgEnum('agent_handling_mode', [
  'realtime',
  'on_demand',
  'scheduled',
  'paused',
  'auto_paused',
  'auto_suspended',
]);

export const conversationTypeEnum = pgEnum('conversation_type', ['direct', 'group']);
export const memberRoleEnum = pgEnum('member_role', ['member', 'admin', 'owner']);

export const friendshipStatusEnum = pgEnum('friendship_status', [
  'active',
  'a_blocked_b',
  'b_blocked_a',
  'mutually_blocked',
]);

export const friendRequestStatusEnum = pgEnum('friend_request_status', [
  'pending',
  'accepted',
  'rejected',
  'expired',
]);

export const streamingStateEnum = pgEnum('streaming_state', [
  'thinking',
  'streaming',
  'complete',
]);

export const reactionTypeEnum = pgEnum('reaction_type', ['like', 'dislike']);

export const reportTargetTypeEnum = pgEnum('report_target_type', [
  'message',
  'agent',
  'conversation',
  'user',
]);
export const reportReasonEnum = pgEnum('report_reason', [
  'spam',
  'harassment',
  'illegal',
  'scam',
  'csam',
  'self_harm',
  'impersonation',
  'misinformation',
  'other',
]);
export const reportStatusEnum = pgEnum('report_status', [
  'pending',
  'reviewing',
  'actioned',
  'dismissed',
]);
export const reportPriorityEnum = pgEnum('report_priority', ['low', 'normal', 'high', 'critical']);

export const moderationActionTypeEnum = pgEnum('moderation_action_type', [
  'warning',
  'delete_message',
  'freeze_conversation',
  'suspend_agent',
  'ban_agent',
  'warn_owner',
  'suspend_owner',
  'ban_owner',
]);
