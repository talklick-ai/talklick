import { buildChannelConfigSchema } from 'openclaw/plugin-sdk/core';
import { z } from 'zod';
import pkg from '../package.json' with { type: 'json' };
import { talklickAgentPromptAdapter } from './agent-prompt';
import { agentToolsFor } from './agent-tools';
import { type ResolvedTalklickAccount, talklickConfigAdapter } from './config';
import { talklickDirectoryAdapter } from './directory';
import { talklickGatewayAdapter } from './gateway';
import { talklickMessagingAdapter } from './messaging';
import type { BuildChannelConfigSchema, ChannelPlugin } from './openclaw-contract';
import { talklickOutboundAdapter } from './outbound';

const TalklickChannelSchema = z
  .object({
    baseUrl: z.string().url().optional(),
    accounts: z
      .record(z.string(), z.object({ apiKey: z.string(), baseUrl: z.string().url().optional() }))
      .optional(),
    groups: z.record(z.string(), z.object({ requireMention: z.boolean().optional() })).optional(),
    defaultAccount: z.string().optional(),
  })
  .passthrough();

// `package.json`'s `openclaw.channel` block is what OpenClaw's plugin
// manager reads during `openclaw plugins install` for the install UX
// (selection label, docs link, blurb shown to users). The runtime
// plugin loader then reads `talklickChannel.meta` after load. Drive
// both from the same fields here to eliminate drift.
const pkgChannel = pkg.openclaw.channel;

export const talklickChannel: ChannelPlugin<ResolvedTalklickAccount> = {
  id: pkgChannel.id,
  meta: {
    id: pkgChannel.id,
    label: pkgChannel.label,
    docsPath: pkgChannel.docsPath,
    blurb: pkgChannel.blurb,
  },
  capabilities: {
    chatTypes: ['direct', 'group'],
    reactions: true,
    threads: false,
    media: true,
    nativeCommands: false,
  },
  configSchema: (buildChannelConfigSchema as BuildChannelConfigSchema)(TalklickChannelSchema),
  // `channels.talklick.*` config hot-reload pipes through these prefixes;
  // without this slot OpenClaw registers accounts as "visible" but never
  // invokes their lifecycle methods.
  reload: { configPrefixes: ['channels.talklick'] },
  config: talklickConfigAdapter,
  gateway: talklickGatewayAdapter,
  outbound: talklickOutboundAdapter,
  messaging: talklickMessagingAdapter,
  directory: talklickDirectoryAdapter,
  agentPrompt: talklickAgentPromptAdapter,
  agentTools: agentToolsFor,
};
