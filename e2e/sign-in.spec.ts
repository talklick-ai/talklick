import { expect, test } from './fixtures';
import { TEST_PASSWORD, USERS } from './users';

test('unauthenticated user signs in and lands on /chat', async ({ asFresh }) => {
  await asFresh.goto('/auth/sign-in');
  await asFresh.locator('input#email').fill(USERS.alice.email);
  await asFresh.locator('input#password').fill(TEST_PASSWORD);
  await asFresh.getByRole('button', { name: /sign in/i }).click();
  await expect(asFresh).toHaveURL(/\/chat(\/.*)?$/);
});

test('wrong password surfaces an error toast', async ({ asFresh }) => {
  await asFresh.goto('/auth/sign-in');
  await asFresh.locator('input#email').fill(USERS.bob.email);
  await asFresh.locator('input#password').fill('not-the-password');
  await asFresh.getByRole('button', { name: /sign in/i }).click();
  // Sonner renders a region labelled "Notifications"; pick the failure toast.
  await expect(asFresh.getByRole('status').first()).toBeVisible({ timeout: 4000 });
  await expect(asFresh).toHaveURL(/\/auth\/sign-in/);
});

test('pre-authenticated user bypasses the form', async ({ asAlice }) => {
  await asAlice.goto('/chat');
  await expect(asAlice).toHaveURL(/\/chat/);
  // Sidebar label is rendered via i18n; assert on something stable.
  await expect(asAlice.getByRole('link', { name: /my conversations/i }).first()).toBeVisible();
});
