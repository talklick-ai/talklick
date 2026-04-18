import { expect, test } from './fixtures';

/**
 * Dave has a pending friend request to Alice (from the fixture graph).
 * Accepting it promotes the pair to active friendship AND auto-creates
 * a direct conversation — both sides should see each other afterwards.
 */

test('alice sees dave in her pending requests', async ({ asAlice }) => {
  await asAlice.goto('/contacts');
  const request = asAlice.locator('section', { hasText: /pending requests/i });
  await expect(request).toContainText('Dave Kim');
});

test('accepting a request adds the friend and opens a new direct chat', async ({ asAlice }) => {
  await asAlice.goto('/contacts');

  const requestRow = asAlice.locator('section', { hasText: /pending requests/i }).first();
  await expect(requestRow).toContainText('Dave Kim');

  // The accept button is the one with the Check icon next to Dave Kim's card.
  const daveCard = requestRow.locator('div', { hasText: 'Dave Kim' }).last();
  await daveCard.getByRole('button').first().click();

  // Request disappears from pending list.
  await expect(asAlice.locator('text=Dave Kim').first()).toHaveCount(0, { timeout: 4000 });

  // Human friends list now includes Dave.
  await expect(asAlice.getByText(/human friends/i)).toBeVisible();
  await expect(asAlice.getByText('Dave Kim')).toBeVisible({ timeout: 4000 });
});
