/**
 * Playwright test-fixture extension: signed-in page per user slug.
 *
 *   test('alice can send a message', async ({ asAlice }) => {
 *     await asAlice.goto('/chat');
 *     ...
 *   });
 *
 * `as<Slug>` is a `Page` already carrying pre-authenticated cookies for that
 * slug. Use `asFresh` for flows that require a clean (unauthenticated) state.
 */

import { test as base, type Page } from '@playwright/test';
import { storageStatePath } from './users';

interface SignedInPages {
  asAlice: Page;
  asBob: Page;
  asFresh: Page;
}

export const test = base.extend<SignedInPages>({
  asAlice: async ({ browser }, use) => {
    const ctx = await browser.newContext({ storageState: storageStatePath('alice') });
    const page = await ctx.newPage();
    await use(page);
    await ctx.close();
  },
  asBob: async ({ browser }, use) => {
    const ctx = await browser.newContext({ storageState: storageStatePath('bob') });
    const page = await ctx.newPage();
    await use(page);
    await ctx.close();
  },
  asFresh: async ({ browser }, use) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await use(page);
    await ctx.close();
  },
});

export { expect } from '@playwright/test';
