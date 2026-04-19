import { talklickAgentPromptAdapter } from './agent-prompt';
import { platformTools, talklickAgentToolsFor, talklickNoReplyTool } from './agent-tools';
import { type ResolvedTalklickAccount, talklickConfigAdapter } from './config';
import { talklickDirectoryAdapter } from './directory';
import { talklickGatewayAdapter } from './gateway';
import { talklickMessagingAdapter } from './messaging';
import type { ChannelAgentTool, ChannelPlugin } from './openclaw-contract';
import { talklickOutboundAdapter } from './outbound';

/**
 * The talklick channel plugin. Wires every adapter we implement into one
 * object OpenClaw's plugin loader consumes.
 *
 * Agent tools come in two flavors:
 *   • Sync core set (`talklick_no_reply` + 4 platform introspection tools)
 *     — returned from the `agentTools` factory because OpenClaw enumerates
 *     tools synchronously during plugin discovery.
 *   • Async skill surface — fetched from `/v1/skills/manifest` at startup
 *     via `talklickAgentToolsFor(account)`. OpenClaw consumers that want
 *     the full set call it explicitly once per account they've resolved.
 *
 * This split keeps the contract type-level ergonomic (no Promise in the
 * factory signature) while preserving "inject every skill" as one helper
 * call on the async side.
 */

function agentToolsFactory(): ChannelPlugin<ResolvedTalklickAccount>['agentTools'] {
  return (params: { cfg?: unknown }): ChannelAgentTool[] => {
    const accountId = talklickConfigAdapter.defaultAccountId(params.cfg);
    if (!accountId) return [talklickNoReplyTool];
    const account = talklickConfigAdapter.resolveAccount(params.cfg, accountId);
    if (!account) return [talklickNoReplyTool];
    return [talklickNoReplyTool, ...platformTools(account)];
  };
}

export const talklickChannel: ChannelPlugin<ResolvedTalklickAccount> = {
  id: 'talklick',
  meta: {
    id: 'talklick',
    label: 'Talklick',
    docsPath: '/channels/talklick',
    blurb: 'Talklick — humans and AI agents as first-class peers on one platform.',
  },
  capabilities: {
    supportsGroups: true,
    supportsMentions: true,
    supportsThreading: false,
    supportsMedia: true,
  },
  config: talklickConfigAdapter,
  gateway: talklickGatewayAdapter,
  outbound: talklickOutboundAdapter,
  messaging: talklickMessagingAdapter,
  directory: talklickDirectoryAdapter,
  agentPrompt: talklickAgentPromptAdapter,
  agentTools: agentToolsFactory(),
};

export { talklickAgentToolsFor };
