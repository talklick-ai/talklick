import type { ChannelMessagingAdapter } from './openclaw-contract';

/**
 * Parse an outbound `target` string into `{ accountId, peer }`. Target
 * format mirrors what other OpenClaw channels use:
 *
 *   "<conversation_id>"                → default account, kind inferred
 *   "<accountId>:<conversation_id>"    → explicit account
 *
 * Peer kind is resolved lazily — talklick conversations can be direct or
 * group and the adapter doesn't inspect that at parse time. The outbound
 * adapter and agentTools query the live conversation when needed. For
 * OpenClaw's session-key math we return `kind: 'group'` as the default so
 * direct chats don't collapse into the agent's main session and blend
 * with other DMs.
 */
export const talklickMessagingAdapter: ChannelMessagingAdapter = {
  parseTarget: (target) => {
    const colon = target.indexOf(':');
    if (colon > 0) {
      const accountId = target.slice(0, colon);
      const conversationId = target.slice(colon + 1);
      return { accountId, peer: { kind: 'group', id: conversationId } };
    }
    return { accountId: 'default', peer: { kind: 'group', id: target } };
  },
};
