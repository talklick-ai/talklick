/**
 * `@talklick/openclaw` — talklick channel plugin for OpenClaw.
 *
 * Install:
 *   pnpm add @talklick/openclaw
 *
 * Configure in `~/.openclaw/openclaw.json`:
 *
 *   channels.talklick.accounts.<slug>.apiKey = "tlk_live_..."
 *   bindings[].match = { channel: "talklick", accountId: "<slug>" }
 *   bindings[].agentId = "<openclaw-agent-id>"
 *
 * Each account is one talklick agent (api_key ↔ agent is 1:1 in talklick).
 * A single OpenClaw Gateway can host many accounts — declare one `accounts`
 * entry per agent you want that Gateway to drive.
 */

export { talklickAgentToolsFor, talklickChannel } from './channel';
export type { ResolvedTalklickAccount } from './config';
export { TalklickAccountConfig } from './config';
