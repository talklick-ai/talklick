import { createTalklickRestClient } from '@talklick/adapter-shared/rest-client';
import type { ResolvedTalklickAccount } from './config';

/**
 * Cached REST client per talklick account. Keyed by `accountId` (stable
 * string) rather than the `ResolvedTalklickAccount` object reference, so
 * the cache survives when OpenClaw re-resolves the account on config
 * reload and hands us a freshly-built object with the same identity.
 */
const byAccountId = new Map<string, ReturnType<typeof createTalklickRestClient>>();

export function clientFor(account: ResolvedTalklickAccount) {
  const cached = byAccountId.get(account.accountId);
  if (cached) return cached;
  const client = createTalklickRestClient({ apiKey: account.apiKey, baseUrl: account.baseUrl });
  byAccountId.set(account.accountId, client);
  return client;
}
