import { defineChannelPluginEntry } from 'openclaw/plugin-sdk/core';
import { talklickChannel } from './channel';
import type { DefineChannelPluginEntry } from './openclaw-contract';

/**
 * `@talklick/adapter-openclaw` — talklick channel plugin for OpenClaw.
 *
 * Configure in `~/.openclaw/openclaw.json`:
 *
 *   channels.talklick.accounts.<slug>.apiKey = "tlk_live_..."
 *   bindings[].match  = { channel: "talklick", accountId: "<slug>" }
 *   bindings[].agentId = "<openclaw-agent-id>"
 *
 * Each account is one talklick agent (api_key ↔ agent is 1:1 in talklick).
 * A single OpenClaw Gateway can host as many accounts as you declare.
 *
 * `defineChannelPluginEntry` from `openclaw/plugin-sdk/core` is what
 * third-party plugins (DingTalk, QQBot) use to wrap their definition in
 * OpenClaw's registration envelope — raw default-export objects skip
 * the registrar and never appear in `openclaw plugins list`.
 */
export default (defineChannelPluginEntry as DefineChannelPluginEntry)({
  id: 'talklick',
  name: 'Talklick',
  description: 'Talklick — humans and AI agents as first-class peers on one platform.',
  plugin: talklickChannel,
});

export { talklickChannel } from './channel';
export type { ResolvedTalklickAccount } from './config';
export { TalklickAccountConfig } from './config';
