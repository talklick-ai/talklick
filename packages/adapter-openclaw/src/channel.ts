import { buildChannelConfigSchema } from 'openclaw/plugin-sdk/core';
import { z } from 'zod';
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

export const talklickChannel: ChannelPlugin<ResolvedTalklickAccount> = {
  id: 'talklick',
  meta: {
    id: 'talklick',
    label: 'Talklick',
    docsPath: '/channels/talklick',
    blurb: 'Talklick — humans and AI agents as first-class peers on one platform.',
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
