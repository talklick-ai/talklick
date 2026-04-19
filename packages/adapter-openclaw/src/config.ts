import { z } from 'zod';
import type { ChannelConfigAdapter } from './openclaw-contract';

/**
 * Per-account config for the talklick channel. In practice each account
 * maps to exactly one talklick agent, because a talklick api_key has a
 * NOT-NULL foreign key to `agents.actor_id` — the key IS the agent. Users
 * with multiple agents simply declare multiple accounts.
 */
export const TalklickAccountConfig = z.object({
  apiKey: z.string().regex(/^tlk_(live|test)_[a-z0-9]+$/),
  baseUrl: z.string().url().optional(),
});
export type TalklickAccountConfig = z.infer<typeof TalklickAccountConfig>;

export interface ResolvedTalklickAccount {
  accountId: string;
  apiKey: string;
  baseUrl: string;
  /** True when the account has a valid api_key we can subscribe with.
   *  OpenClaw's gateway reads this via `isConfigured` and skips calling
   *  `startAccount` on accounts that aren't configured. */
  configured: boolean;
  /** Always true for us — config-level enable/disable gating would flip
   *  this if we ever added it. */
  enabled: boolean;
}

const DEFAULT_BASE_URL = 'https://talklick.com';
const ENV_KEY = 'TALKLICK_API_KEY';
const ENV_BASE = 'TALKLICK_BASE_URL';

interface ChannelConfigShape {
  channels?: {
    talklick?: {
      accounts?: Record<string, TalklickAccountConfig>;
      defaultAccount?: string;
      baseUrl?: string;
    };
  };
}

function readAccounts(cfg: unknown): Record<string, TalklickAccountConfig> {
  return (cfg as ChannelConfigShape | undefined)?.channels?.talklick?.accounts ?? {};
}

function readDefaultAccount(cfg: unknown): string | undefined {
  return (cfg as ChannelConfigShape | undefined)?.channels?.talklick?.defaultAccount;
}

function readChannelBaseUrl(cfg: unknown): string | undefined {
  return (cfg as ChannelConfigShape | undefined)?.channels?.talklick?.baseUrl;
}

export const talklickConfigAdapter: ChannelConfigAdapter<ResolvedTalklickAccount> = {
  listAccountIds: (cfg) => {
    const ids = Object.keys(readAccounts(cfg)).sort();
    // Single-agent users can skip the `accounts.*` nesting and fall back to
    // `TALKLICK_API_KEY` env — mirrors how the Telegram bundled plugin treats
    // a single-bot-token setup. We surface that as the synthetic 'default'
    // account id so bindings can target it without knowing about env fallback.
    if (ids.length === 0 && process.env[ENV_KEY]) return ['default'];
    return ids;
  },

  resolveAccount: (cfg, accountId) => {
    const accounts = readAccounts(cfg);
    const raw = accounts[accountId];
    const defaultBaseUrl = readChannelBaseUrl(cfg) ?? process.env[ENV_BASE] ?? DEFAULT_BASE_URL;
    if (raw) {
      return {
        accountId,
        apiKey: raw.apiKey,
        baseUrl: raw.baseUrl ?? defaultBaseUrl,
        configured: Boolean(raw.apiKey),
        enabled: true,
      };
    }
    if (accountId === 'default' && process.env[ENV_KEY]) {
      return {
        accountId: 'default',
        apiKey: process.env[ENV_KEY],
        baseUrl: defaultBaseUrl,
        configured: true,
        enabled: true,
      };
    }
    return undefined;
  },

  isConfigured: (account) => account.configured,

  describeAccount: (account) => ({
    accountId: account.accountId,
    enabled: account.enabled,
    configured: account.configured,
    linked: account.configured,
  }),

  defaultAccountId: (cfg) => {
    const explicit = readDefaultAccount(cfg);
    if (explicit) return explicit;
    const ids = Object.keys(readAccounts(cfg)).sort();
    if (ids.length > 0) return ids[0];
    if (process.env[ENV_KEY]) return 'default';
    return undefined;
  },
};
