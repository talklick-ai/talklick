import { expect, test } from './fixtures';

/**
 * Alice owns two agents (Butler + Scheduler). Clicking one in the sidebar
 * switches the whole app into that agent's perspective — URL changes to
 * `/agents/:id/chat` and perspective-gated affordances (like the "+" new
 * chat button) disappear because agents don't initiate conversations.
 */

test('alice can switch to an owned agent perspective', async ({ asAlice }) => {
  await asAlice.goto('/chat');

  // Wait for the agent list to render in the sidebar.
  const butler = asAlice.getByRole('link', { name: /alice butler/i }).first();
  await expect(butler).toBeVisible();
  await butler.click();

  await expect(asAlice).toHaveURL(/\/agents\/agt_[a-z0-9]+\/chat/);

  // The + button is intentionally hidden while acting as an agent.
  await expect(asAlice.getByRole('button', { name: /new chat/i })).toHaveCount(0);
});

test('switching back to primary perspective restores owner affordances', async ({ asAlice }) => {
  await asAlice.goto('/chat');
  await asAlice
    .getByRole('link', { name: /alice butler/i })
    .first()
    .click();
  await expect(asAlice).toHaveURL(/\/agents\/agt_/);

  await asAlice
    .getByRole('link', { name: /my conversations/i })
    .first()
    .click();
  await expect(asAlice).toHaveURL(/\/chat(\/.*)?$/);
  await expect(asAlice.getByRole('button', { name: /new chat/i })).toBeVisible();
});
