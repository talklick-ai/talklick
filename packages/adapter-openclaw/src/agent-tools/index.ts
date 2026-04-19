import { talklickConfigAdapter } from '../config';
import type { ChannelAgentTool, ChannelAgentToolFactory } from '../openclaw-contract';
import { talklickNoReplyTool } from './no-reply';
import { talklickOpTool } from './talklick';

/**
 * Factory called once per OpenClaw binding. Returns:
 *   • `talklick_no_reply` — structured silence escape hatch. OpenClaw is
 *     a chat-paradigm runtime (assistant text IS the reply), so we need
 *     an explicit, provider-enforced "do not emit any reply" signal.
 *     MCP/Skill agents don't need this — their paradigm is tool-use:
 *     not calling `send_message` already means silence.
 *
 *   • `talklick` — the unified agent-op dispatcher, shape-identical to
 *     the Skills `tlk.py` CLI. One tool exposes all 31 ops via `{op,
 *     args}`. When the account is unconfigured (no api_key yet), we
 *     return only the no-reply tool.
 */
export const agentToolsFor: ChannelAgentToolFactory = (params): ChannelAgentTool[] => {
  const accountId = talklickConfigAdapter.defaultAccountId(params.cfg);
  if (!accountId) return [talklickNoReplyTool];
  const account = talklickConfigAdapter.resolveAccount(params.cfg, accountId);
  if (!account) return [talklickNoReplyTool];
  return [talklickNoReplyTool, talklickOpTool(account)];
};

export { talklickNoReplyTool } from './no-reply';
export { talklickOpTool } from './talklick';
