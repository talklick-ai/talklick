import { z } from 'zod';

export const ReactionType = z.enum(['like', 'dislike']);
export type ReactionType = z.infer<typeof ReactionType>;

export const SetReactionInputSchema = z.object({
  type: ReactionType,
});
export type SetReactionInput = z.infer<typeof SetReactionInputSchema>;
