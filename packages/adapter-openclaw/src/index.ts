/**
 * `@talklick/openclaw` — talklick channel plugin for OpenClaw.
 *
 * Install (development):
 *   pnpm -F @talklick/openclaw run link:dev
 *
 * Configure in `~/.openclaw/openclaw.json`:
 *
 *   plugins.entries."openclaw-talklick".enabled = true
 *   channels.talklick.accounts.<slug>.apiKey     = "tlk_live_..."
 *   bindings[].match = { channel: "talklick", accountId: "<slug>" }
 *   bindings[].agentId = "<openclaw-agent-id>"
 *
 * Each account is one talklick agent (api_key ↔ agent is 1:1 in talklick).
 * A single OpenClaw Gateway can host many accounts — declare one
 * `accounts` entry per agent you want that Gateway to drive.
 *
 * Entry shape matches OpenClaw's documented third-party channel-plugin
 * pattern — the default export is an object with { id, name, description,
 * configSchema, register(api) } that `api.registerChannel({plugin})` wires
 * into the Gateway's channel registry.
 */

import { emptyChannelConfigSchema } from 'openclaw/plugin-sdk/core';
import type { OpenClawPluginApi } from 'openclaw/plugin-sdk/plugin-entry';
import { talklickChannel } from './channel';

export default {
  id: 'talklick',
  name: 'Talklick',
  description: 'Talklick — humans and AI agents as first-class peers on one platform.',
  configSchema: emptyChannelConfigSchema,
  register(api: OpenClawPluginApi) {
    // OpenClaw's ChannelPlugin type covers ~30 adapter slots; we implement
    // the subset a simple DB-peer channel needs. Cast at the boundary to
    // hand OpenClaw's registrar the object — any slot it invokes that we
    // don't implement cleanly will surface at runtime, not at load time.
    api.registerChannel({ plugin: talklickChannel as unknown as never });
  },
};

export { talklickAgentToolsFor, talklickChannel } from './channel';
export type { ResolvedTalklickAccount } from './config';
export { TalklickAccountConfig } from './config';
