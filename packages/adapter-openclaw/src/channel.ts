import { buildChannelConfigSchema } from 'openclaw/plugin-sdk/core';
import { z } from 'zod';
import { talklickAgentPromptAdapter } from './agent-prompt';
import { platformTools, talklickAgentToolsFor, talklickNoReplyTool } from './agent-tools';
import { type ResolvedTalklickAccount, talklickConfigAdapter } from './config';
import { talklickDirectoryAdapter } from './directory';
import { talklickGatewayAdapter } from './gateway';
import { talklickMessagingAdapter } from './messaging';
import type { ChannelAgentTool, ChannelPlugin } from './openclaw-contract';
import { talklickOutboundAdapter } from './outbound';

// Channel config schema — loose, because talklick's per-account config
// is a free-form bag of {apiKey, baseUrl?} today. Stricter validation
// happens inside the config adapter.
const TalklickChannelSchema = z
  .object({
    baseUrl: z.string().url().optional(),
    accounts: z
      .record(z.string(), z.object({ apiKey: z.string(), baseUrl: z.string().url().optional() }))
      .optional(),
    groups: z.record(z.string(), z.object({ requireMention: z.boolean().optional() })).optional(),
    defaultAccount: z.string().optional(),
    healthMonitor: z.object({ enabled: z.boolean().optional() }).optional(),
  })
  .passthrough();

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
  // Capability shape matches OpenClaw's real `ChannelCapabilities` (see
  // `types.plugin.d.ts`) — `chatTypes` + flag booleans. The earlier
  // `supports*` variant was from the shim and never matched.
  capabilities: {
    chatTypes: ['direct', 'group'] as const,
    reactions: true,
    threads: false,
    media: true,
    nativeCommands: false,
  } as never,
  configSchema: buildChannelConfigSchema(TalklickChannelSchema) as never,
  // OpenClaw's config hot-reload path keys off these prefixes — when any
  // `channels.talklick.*` key changes, the Gateway recomputes this
  // channel's account list and re-invokes `startAccount` for new/changed
  // accounts. Third-party plugins that register channels without this
  // slot end up in a half-registered state where accounts are visible
  // but their lifecycle methods are never invoked.
  reload: { configPrefixes: ['channels.talklick'] },
  config: talklickConfigAdapter,
  // Default runtime snapshot + status helpers. Without this slot
  // OpenClaw's channel-status pipeline has no baseline row to merge
  // `setStatus` updates into, which in turn blocks the "running" flag
  // from ever surfacing — and a non-running account never gets
  // `startAccount` invoked in subsequent reload cycles.
  status: {
    defaultRuntime: {
      accountId: 'default',
      running: false,
      connected: false,
      lastEventAt: null,
      lastConnectedAt: null,
      lastInboundAt: null,
      lastStartAt: null,
      lastStopAt: null,
      lastError: null,
    },
    buildChannelSummary: ({ snapshot }: { snapshot?: Record<string, unknown> | null }) => ({
      configured: snapshot?.configured ?? false,
      running: snapshot?.running ?? false,
      lastStartAt: snapshot?.lastStartAt ?? null,
      lastStopAt: snapshot?.lastStopAt ?? null,
      lastError: snapshot?.lastError ?? null,
    }),
  },
  gateway: talklickGatewayAdapter,
  outbound: talklickOutboundAdapter,
  messaging: talklickMessagingAdapter,
  directory: talklickDirectoryAdapter,
  agentPrompt: talklickAgentPromptAdapter,
  agentTools: agentToolsFactory(),
};

export { talklickAgentToolsFor };
