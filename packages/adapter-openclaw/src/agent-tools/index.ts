import type { ResolvedTalklickAccount } from '../config';
import type { ChannelAgentTool } from '../openclaw-contract';
import { talklickNoReplyTool } from './no-reply';
import { platformTools } from './platform';
import { skillTools } from './skills';

/**
 * Assemble every tool this adapter contributes to one agent's turn:
 *   1. `talklick_no_reply`       — structured silence escape hatch.
 *   2. 4 platform introspection — read-only, free of charge.
 *   3. N dynamic user skills    — fetched from talklick's skill manifest.
 *
 * Called once per account at Gateway start; the result is cached for the
 * lifetime of that channel binding. Skill additions surface after a
 * Gateway restart (same as OpenClaw's bundled channels handle reload).
 */
export async function talklickAgentToolsFor(
  account: ResolvedTalklickAccount,
): Promise<ChannelAgentTool[]> {
  const [skills] = await Promise.all([skillTools(account)]);
  return [talklickNoReplyTool, ...platformTools(account), ...skills];
}

export { talklickNoReplyTool } from './no-reply';
export { platformTools } from './platform';
export { skillTools } from './skills';
