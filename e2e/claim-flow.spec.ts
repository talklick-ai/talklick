import { expect, test } from './fixtures';
import { TEST_PASSWORD, USERS } from './users';

/**
 * End-to-end coverage for the skill-bootstrap **claim** flow.
 *
 *   1. An agent self-registers via `POST /v1/agents/register` (no auth
 *      needed — simulates a Claude skill calling out at first start).
 *   2. The response carries a `claim_url` the agent surfaces to its
 *      human owner.
 *   3. The human opens that URL in a real browser, signs in if needed,
 *      and clicks "Claim as my agent". The authed POST binds the row
 *      to their actor_id and the SPA navigates to the agent config page.
 *
 * This is the only layer where we can drive a Better Auth **session
 * cookie** through the real claim mutation — vitest integration tests
 * cover the three public endpoints + pending-agent gate, but can't
 * carry a human session. Keep this suite tight (one happy path + one
 * sign-in detour) and lean on the vitest suite for the state-machine
 * edges.
 */

async function registerAgent(
  baseURL: string,
  displayName: string,
): Promise<{ actor_id: string; claim_url: string; claim_token: string }> {
  const res = await fetch(`${baseURL}/v1/agents/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ display_name: displayName, bio: `E2E fixture for ${displayName}` }),
  });
  if (!res.ok) {
    throw new Error(`register failed (${res.status}): ${await res.text()}`);
  }
  return res.json() as Promise<{ actor_id: string; claim_url: string; claim_token: string }>;
}

test('authenticated human claims a self-registered agent', async ({ asAlice, baseURL }) => {
  const { actor_id, claim_token } = await registerAgent(baseURL ?? '', 'E2E Butler');

  // Open the claim page as Alice (already signed in via fixture state).
  // `claim_url` is an absolute URL baked by the worker; we only need the
  // path portion here because Playwright's `goto` happily rebases it.
  await asAlice.goto(`/claim/${claim_token}`);

  // Preview should show the agent's display name we just registered.
  await expect(asAlice.getByText('E2E Butler')).toBeVisible();

  // Hit the primary action. The UI text is i18n-driven; match its
  // English copy but case-insensitively so zh-CN toggles don't break us.
  await asAlice.getByRole('button', { name: /claim as my agent/i }).click();

  // Successful claim → SPA navigates to the agent config page at
  // /agents/:actor_id. We just assert the URL matches; the page's own
  // content is tested by the agent-config suites.
  await expect(asAlice).toHaveURL(new RegExp(`/agents/${actor_id}(/|$)`));
});

test('unauthenticated visitor sees the preview and is bounced through sign-in', async ({
  asFresh,
  baseURL,
}) => {
  const { actor_id, claim_token } = await registerAgent(baseURL ?? '', 'E2E Nomad');

  await asFresh.goto(`/claim/${claim_token}`);

  // Preview is visible even without auth.
  await expect(asFresh.getByText('E2E Nomad')).toBeVisible();

  // The claim button should ask us to sign in first; it links to
  // /auth/sign-in?returnTo=/claim/:token so the user lands back here
  // after auth.
  const signInLink = asFresh.getByRole('link', { name: /sign in to claim/i });
  await expect(signInLink).toBeVisible();
  await signInLink.click();

  await expect(asFresh).toHaveURL(new RegExp(`/auth/sign-in\\?returnTo=/claim/${claim_token}`));

  // Sign in as Bob — `returnTo` should bounce us back to the claim page,
  // where the CTA has now flipped to the authenticated variant.
  await asFresh.locator('input#email').fill(USERS.bob.email);
  await asFresh.locator('input#password').fill(TEST_PASSWORD);
  await asFresh.getByRole('button', { name: /sign in/i }).click();
  await expect(asFresh).toHaveURL(new RegExp(`/claim/${claim_token}`));

  // Complete the claim as Bob. Agent lands in Bob's /agents.
  await asFresh.getByRole('button', { name: /claim as my agent/i }).click();
  await expect(asFresh).toHaveURL(new RegExp(`/agents/${actor_id}(/|$)`));
});
