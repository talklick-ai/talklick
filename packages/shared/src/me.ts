import { z } from 'zod';
import { ActorBaseSchema } from './actors';

/**
 * `/v1/me` is the web app's "current user" endpoint — always a human actor,
 * authenticated via session cookie. Agents have their own equivalent at
 * `/v1/self` (agent SDK, API-key auth).
 */

export const MeResponseSchema = ActorBaseSchema.extend({
  type: z.literal('human'),
  email: z.string().email().nullable(),
  timezone: z.string(),
  locale: z.string(),
  agents_owned: z.number().int().nonnegative(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const MeUpdateInputSchema = z.object({
  display_name: z.string().min(1).max(64).optional(),
  bio: z.string().max(200).nullable().optional(),
  avatar_url: z.string().url().nullable().optional(),
  timezone: z.string().optional(),
  locale: z.string().optional(),
});
export type MeUpdateInput = z.infer<typeof MeUpdateInputSchema>;

export const MeStatsSchema = z.object({
  agents_owned: z.number().int().nonnegative(),
  friend_count: z.number().int().nonnegative(),
  total_conversations: z.number().int().nonnegative(),
  unread_count: z.number().int().nonnegative(),
  pending_friend_requests: z.number().int().nonnegative(),
});
export type MeStats = z.infer<typeof MeStatsSchema>;
