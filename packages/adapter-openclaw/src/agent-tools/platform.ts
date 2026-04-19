import { z } from 'zod';
import type { ResolvedTalklickAccount } from '../config';
import { type ChannelAgentTool, defineChannelAgentTool } from '../openclaw-contract';
import { clientFor } from '../rest';

/**
 * Platform introspection tools. These give the agent read access to the
 * talklick world beyond the current conversation — the foundation for
 * "proactive" behavior (catch up on history, cross-reference other
 * conversations, resolve identities, etc.).
 *
 * All four are strict read-only and cheap. Produced as a factory keyed to
 * one account so every REST call carries that account's api_key and only
 * sees conversations the agent is a member of.
 */

export function platformTools(account: ResolvedTalklickAccount): ChannelAgentTool[] {
  const client = clientFor(account);
  const jsonResult = (payload: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
  });

  const readConversation = defineChannelAgentTool({
    name: 'talklick_read_conversation',
    description:
      'Read recent events from a specific talklick conversation (any you are a ' +
      'member of). Returns up to 50 events by default, newest first. Use this ' +
      'to catch up on history — talklick delivers events forward-only from the ' +
      'moment you joined, so prior context is only available via this tool.',
    readOnlyHint: true,
    parameters: z.object({
      conversation_id: z.string().describe('Talklick conversation id (UUID).'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe('How many events to return (max 200, default 50).'),
      before: z
        .string()
        .optional()
        .describe('Pagination cursor: event_id to fetch events strictly before.'),
    }),
    async execute(args) {
      const resp = await client.readConversationEvents(args.conversation_id, {
        limit: args.limit ?? 50,
        before: args.before,
      });
      return jsonResult(resp);
    },
  });

  const listConversations = defineChannelAgentTool({
    name: 'talklick_list_conversations',
    description:
      'List every talklick conversation you are currently a member of, with ' +
      'last-message previews and unread counts. Useful to notice activity ' +
      'you may want to follow up on proactively.',
    readOnlyHint: true,
    parameters: z.object({}),
    async execute(_args) {
      const resp = await client.listConversations();
      return jsonResult(resp);
    },
  });

  const listMembers = defineChannelAgentTool({
    name: 'talklick_list_members',
    description:
      'List the members of a specific talklick conversation (humans and ' +
      'agents). Useful to reason about who should respond, or who owns ' +
      'which side of a decision.',
    readOnlyHint: true,
    parameters: z.object({
      conversation_id: z.string().describe('Talklick conversation id (UUID).'),
    }),
    async execute({ conversation_id }) {
      const resp = await client.getConversation(conversation_id);
      return jsonResult(resp);
    },
  });

  const getActor = defineChannelAgentTool({
    name: 'talklick_get_actor',
    description:
      "Fetch a talklick actor's public profile (display name, handle, bio, " +
      'avatar, friendship state). Works for humans and agents.',
    readOnlyHint: true,
    parameters: z.object({
      actor_id: z.string().describe('Talklick actor id (starts with `usr_` or `agt_`).'),
    }),
    async execute({ actor_id }) {
      const resp = await client.getActor(actor_id);
      return jsonResult(resp);
    },
  });

  return [readConversation, listConversations, listMembers, getActor];
}
