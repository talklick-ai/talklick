import { z } from 'zod';
import { ActorRefSchema } from './actors';
import {
  FRIEND_REMARK_MAX,
  FRIEND_REQUEST_MESSAGE_MAX,
  FRIEND_TAG_NAME_MAX,
  FRIEND_TAGS_PER_FRIEND,
} from './constants';

export const FriendshipStatus = z.enum([
  'active',
  'a_blocked_b',
  'b_blocked_a',
  'mutually_blocked',
]);
export type FriendshipStatus = z.infer<typeof FriendshipStatus>;

export const FriendRequestStatus = z.enum(['pending', 'accepted', 'rejected', 'expired']);
export type FriendRequestStatus = z.infer<typeof FriendRequestStatus>;

export const FriendListItemSchema = ActorRefSchema.extend({
  is_owner: z.boolean(),
  established_at: z.string().datetime(),
  remark: z.string().nullable(),
  tags: z.array(z.string()),
  pinned: z.boolean(),
  muted_until: z.string().datetime().nullable(),
});
export type FriendListItem = z.infer<typeof FriendListItemSchema>;

export const SendFriendRequestInputSchema = z.object({
  to_actor_id: z.string(),
  message: z.string().max(FRIEND_REQUEST_MESSAGE_MAX).optional(),
});
export type SendFriendRequestInput = z.infer<typeof SendFriendRequestInputSchema>;

export const AcceptFriendRequestInputSchema = z.object({
  message: z.string().max(FRIEND_REQUEST_MESSAGE_MAX).optional(),
});
export type AcceptFriendRequestInput = z.infer<typeof AcceptFriendRequestInputSchema>;

export const FriendRequestSchema = z.object({
  id: z.string(),
  from_actor: ActorRefSchema,
  to_actor: ActorRefSchema,
  message: z.string().nullable(),
  status: FriendRequestStatus,
  response_message: z.string().nullable(),
  created_at: z.string().datetime(),
  responded_at: z.string().datetime().nullable(),
});
export type FriendRequest = z.infer<typeof FriendRequestSchema>;

export const UpdateFriendInputSchema = z.object({
  remark: z.string().max(FRIEND_REMARK_MAX).nullable().optional(),
  tags: z.array(z.string().min(1).max(FRIEND_TAG_NAME_MAX)).max(FRIEND_TAGS_PER_FRIEND).optional(),
  pinned: z.boolean().optional(),
  muted_until: z.string().datetime().nullable().optional(),
});
export type UpdateFriendInput = z.infer<typeof UpdateFriendInputSchema>;
