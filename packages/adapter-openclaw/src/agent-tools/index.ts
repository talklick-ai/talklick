import { talklickConfigAdapter } from '../config';
import type { ChannelAgentTool, ChannelAgentToolFactory } from '../openclaw-contract';
import { talklickNoReplyTool } from './no-reply';
import { platformTools } from './platform';

/**
 * Factory called once per OpenClaw binding. Returns:
 *   • `talklick_no_reply` — structured silence escape hatch.
 *   • Four platform introspection tools scoped to the account's api_key.
 *
 * The factory runs synchronously because OpenClaw enumerates tools during
 * plugin discovery. Platform tool handlers are async — they lazy-build
 * their REST client the first time the model invokes them.
 */
export const agentToolsFor: ChannelAgentToolFactory = (params): ChannelAgentTool[] => {
  const accountId = talklickConfigAdapter.defaultAccountId(params.cfg);
  if (!accountId) return [talklickNoReplyTool];
  const account = talklickConfigAdapter.resolveAccount(params.cfg, accountId);
  if (!account) return [talklickNoReplyTool];
  return [talklickNoReplyTool, ...platformTools(account)];
};

export { talklickNoReplyTool } from './no-reply';
export { platformTools } from './platform';
