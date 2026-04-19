import type { ResolvedTalklickAccount } from './config';
import type { ChannelDirectoryAdapter, ChannelDirectoryEntry } from './openclaw-contract';
import { clientFor } from './rest';

/**
 * Expose the agent's talklick conversations to OpenClaw's directory
 * surfaces (discovery, `/status` cards, etc.). Read-only; one HTTP call
 * per invocation. Entries are labeled for the discovery UI — id is the
 * talklick `conversation_id`, which is what the outbound adapter expects.
 */

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  title: string;
}

export const talklickDirectoryAdapter: ChannelDirectoryAdapter<ResolvedTalklickAccount> = {
  async listEntries(account): Promise<ChannelDirectoryEntry[]> {
    const client = clientFor(account);
    const resp = (await client.listConversations()) as {
      conversations?: ConversationListItem[];
    } | null;
    const conversations = resp?.conversations ?? [];
    return conversations.map((c) => ({
      kind: c.type === 'direct' ? 'user' : 'group',
      accountId: account.accountId,
      id: c.id,
      label: c.title,
    }));
  },
};
