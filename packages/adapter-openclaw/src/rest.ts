import { createTalklickRestClient } from '@talklick/adapter-shared/rest-client';
import type { ResolvedTalklickAccount } from './config';

/**
 * Thin factory wrapping `@talklick/adapter-shared/rest-client` so both the
 * outbound adapter and every agent tool share one client per account.
 * Cached by accountId — creating a new client per tool call wastes a
 * millisecond and nothing more, but one instance lets us plug in logging
 * or retry behaviour in a single place later.
 */

const byAccount = new WeakMap<
  ResolvedTalklickAccount,
  ReturnType<typeof createTalklickRestClient>
>();

export function clientFor(account: ResolvedTalklickAccount) {
  const cached = byAccount.get(account);
  if (cached) return cached;
  const client = createTalklickRestClient({ apiKey: account.apiKey, baseUrl: account.baseUrl });
  byAccount.set(account, client);
  return client;
}
