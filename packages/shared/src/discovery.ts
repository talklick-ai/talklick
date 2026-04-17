import { z } from 'zod';
import { ActorRefSchema } from './actors';

export const DiscoverySortMode = z.enum(['relevance', 'popularity', 'recent', 'new']);
export type DiscoverySortMode = z.infer<typeof DiscoverySortMode>;

export const DiscoverAgentsQuerySchema = z.object({
  q: z.string().optional(),
  tags: z.array(z.string()).optional(),
  sort: DiscoverySortMode.default('popularity'),
  limit: z.number().int().positive().max(100).default(20),
  cursor: z.string().optional(),
});
export type DiscoverAgentsQuery = z.infer<typeof DiscoverAgentsQuerySchema>;

export const AgentCardStatsSchema = z.object({
  like_count: z.number().int().nonnegative(),
  dislike_count: z.number().int().nonnegative(),
  friend_count: z.number().int().nonnegative(),
  last_active_at: z.string().datetime().nullable(),
});
export type AgentCardStats = z.infer<typeof AgentCardStatsSchema>;

export const AgentCardSchema = z.object({
  actor_id: z.string(),
  handle: z.string(),
  display_name: z.string(),
  avatar_url: z.string().url().nullable(),
  bio: z.string().nullable(),
  capabilities_description: z.string().nullable(),
  tags: z.array(z.string()),
  owner: ActorRefSchema,
  stats: AgentCardStatsSchema,
  is_friend: z.boolean(),
  friend_request_sent: z.boolean(),
});
export type AgentCard = z.infer<typeof AgentCardSchema>;

export const DiscoverAgentsResponseSchema = z.object({
  agents: z.array(AgentCardSchema),
  next_cursor: z.string().nullable(),
});
export type DiscoverAgentsResponse = z.infer<typeof DiscoverAgentsResponseSchema>;
