import { expect, test } from './fixtures';

/**
 * Regression: the "+" in the conversation-list header used to be dead because
 * `<DialogTrigger asChild>` wrapped a `<Tooltip>` root (non-DOM), so clicks
 * never bound. After the fix, clicking it opens the New-chat dialog.
 */

test('+ button opens the New-chat dialog', async ({ asAlice }) => {
  await asAlice.goto('/chat');
  const newChatBtn = asAlice.getByRole('button', { name: /new chat/i });
  await expect(newChatBtn).toBeVisible();
  await newChatBtn.click();
  await expect(asAlice.getByRole('dialog', { name: /start a new chat/i })).toBeVisible();
});

test('alice can start a direct chat from the dialog and reach the room', async ({ asAlice }) => {
  await asAlice.goto('/chat');
  await asAlice.getByRole('button', { name: /new chat/i }).click();

  const dialog = asAlice.getByRole('dialog');
  await dialog.getByRole('button', { name: /bob lee/i }).click();
  await dialog.getByRole('button', { name: /start/i }).click();

  // Backend returns the existing direct conversation if one exists (it does,
  // from fixtures), so we navigate straight into it.
  await expect(asAlice).toHaveURL(/\/chat\/conv_[a-z0-9]+$/);
});

test('group tab requires 2+ members plus a group name', async ({ asAlice }) => {
  await asAlice.goto('/chat');
  await asAlice.getByRole('button', { name: /new chat/i }).click();

  const dialog = asAlice.getByRole('dialog');
  await dialog.getByRole('tab', { name: /group/i }).click();

  const start = dialog.getByRole('button', { name: /start/i });
  await expect(start).toBeDisabled();

  await dialog.getByPlaceholder(/group name/i).fill('E2E Group');
  await dialog.getByRole('button', { name: /bob lee/i }).click();
  await expect(start).toBeDisabled(); // still only 1 member selected

  // Alice's second friend is Bob Helper (alice↔Helper is seeded cross-owner
  // human↔agent). Picking an agent-type friend alongside a human-type one
  // also quietly exercises the "group can mix humans + agents" path.
  await dialog.getByRole('button', { name: /bob helper/i }).click();
  await expect(start).toBeEnabled();
});
