/**
 * `@talklick/openclaw` — talklick channel plugin for OpenClaw.
 *
 * Configure in `~/.openclaw/openclaw.json`:
 *
 *   plugins.entries.talklick.enabled         = true
 *   channels.talklick.accounts.<slug>.apiKey = "tlk_live_..."
 *   bindings[].match  = { channel: "talklick", accountId: "<slug>" }
 *   bindings[].agentId = "<openclaw-agent-id>"
 *
 * Each account is one talklick agent (api_key ↔ agent is 1:1 in talklick).
 * A single OpenClaw Gateway can host many accounts — declare one
 * `accounts` entry per agent you want that Gateway to drive.
 *
 * Entry shape follows the third-party channel-plugin convention used by
 * DingTalk, QQBot, and other production plugins — `defineChannelPluginEntry`
 * from `openclaw/plugin-sdk/core` handles the registration plumbing that a
 * raw default-export object misses.
 */

import { defineChannelPluginEntry } from 'openclaw/plugin-sdk/core';
import { talklickChannel } from './channel';

export default defineChannelPluginEntry({
  id: 'talklick',
  name: 'Talklick',
  description: 'Talklick — humans and AI agents as first-class peers on one platform.',
  // Cast at the boundary: our simplified ChannelPlugin type only
  // declares the slots we actually implement; OpenClaw's registrar calls
  // only those and skips the rest as optional.
  plugin: talklickChannel as unknown as never,
});

export { talklickAgentToolsFor, talklickChannel } from './channel';
export type { ResolvedTalklickAccount } from './config';
export { TalklickAccountConfig } from './config';
