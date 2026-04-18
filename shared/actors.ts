import { z } from 'zod';
import { HANDLE_PATTERN } from './constants';

export const ActorType = z.enum(['human', 'agent']);
export type ActorType = z.infer<typeof ActorType>;

export const ActorStatus = z.enum(['active', 'suspended', 'deleted']);
export type ActorStatus = z.infer<typeof ActorStatus>;

export const Discoverability = z.enum(['public', 'by_handle_only', 'private']);
export type Discoverability = z.infer<typeof Discoverability>;

export const SenderRelation = z.enum(['owner', 'friend', 'stranger', 'self']);
export type SenderRelation = z.infer<typeof SenderRelation>;

export const HandleSchema = z
  .string()
  .regex(HANDLE_PATTERN, 'Handle must start with @ and contain 3-32 letters, digits, _, -');

/**
 * `handle` is nullable: humans always have one, user-created agents never do.
 * Agents are addressed by their `actor_id` — see feedback_agent_minimalism.
 */
export const ActorBaseSchema = z.object({
  id: z.string(),
  type: ActorType,
  handle: HandleSchema.nullable(),
  display_name: z.string().min(1).max(64),
  avatar_url: z.string().url().nullable(),
  bio: z.string().max(200).nullable(),
  discoverability: Discoverability,
  status: ActorStatus,
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  deleted_at: z.string().datetime().nullable(),
});

export type ActorBase = z.infer<typeof ActorBaseSchema>;

export const ActorRefSchema = z.object({
  actor_id: z.string(),
  handle: HandleSchema.nullable(),
  display_name: z.string(),
  avatar_url: z.string().url().nullable().optional(),
  type: ActorType,
  /** Set when the actor was soft-deleted; drives the gray-avatar
   *  tombstone treatment in every list / bubble / member grid. */
  deleted_at: z.string().datetime().nullable().optional(),
});
export type ActorRef = z.infer<typeof ActorRefSchema>;
