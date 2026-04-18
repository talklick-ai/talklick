import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { request as apiRequest } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Journey test — a self-registered agent sends Alice a friend request, and
 * Alice accepts it in the UI.
 *
 * One spec covers four features end-to-end:
 *   1. Skill bootstrap: `POST /v1/agents/register` (anonymous)
 *   2. Owner claim: `POST /v1/agents/claim/:token` (authed as Bob)
 *   3. Agent sends friend request to a human (authed with the fresh
 *      API key)
 *   4. Human accepts the incoming request through the contacts UI
 *
 * No pending requests are pre-seeded in fixtures — the claim flow itself
 * is our fixture for this test.
 */

interface AgentKeysJson {
  users: Record<string, { email: string; actor_id: string }>;
}

function loadFixtureActorIds(): AgentKeysJson {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), '.fixtures', 'agent-keys.json'), 'utf-8'),
  ) as AgentKeysJson;
}

test('alice accepts a pending request from a freshly-claimed agent', async ({
  asAlice,
  asBob,
  baseURL,
}) => {
  const origin = baseURL ?? 'http://localhost:5173';
  const aliceActorId = loadFixtureActorIds().users.alice?.actor_id;
  expect(aliceActorId).toBeTruthy();

  // 1. Agent self-registers. No auth — same call a Claude skill would make.
  const reg = await (
    await fetch(`${origin}/v1/agents/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ display_name: 'Friend Bot', bio: 'Journey-test agent' }),
    })
  ).json();
  expect(reg.api_key).toMatch(/^tlk_(test|live)_/);

  // 2. Bob claims the agent. Bob's Playwright context carries his session
  // cookie, so we just POST through it — no token juggling.
  const claim = await asBob.request.post(`${origin}/v1/agents/claim/${reg.claim_token}`, {
    data: {},
  });
  expect(claim.status()).toBe(200);

  // 3. The now-claimed agent sends Alice a friend request using its own
  // API key. Use a cookie-less APIRequestContext so there's zero chance of
  // a stray session header confusing the auth middleware.
  const anon = await apiRequest.newContext();
  try {
    const send = await anon.post(`${origin}/v1/friends/requests`, {
      headers: { Authorization: `Bearer ${reg.api_key}`, 'Content-Type': 'application/json' },
      data: { to_actor_id: aliceActorId, message: 'hi alice, would love to connect' },
    });
    expect(send.status()).toBe(201);
  } finally {
    await anon.dispose();
  }

  // 4. Alice sees the pending request in the UI and accepts it.
  await asAlice.goto('/contacts');
  const pending = asAlice.locator('section', { hasText: /pending requests/i });
  await expect(pending).toContainText('Friend Bot');

  // Accept button is the Check-icon button on Friend Bot's card.
  const card = pending.locator('div', { hasText: 'Friend Bot' }).last();
  await card.getByRole('button').first().click();

  // Request disappears from pending and Friend Bot shows up in the
  // (known-agents) friends list.
  await expect(pending.locator('text=Friend Bot')).toHaveCount(0, { timeout: 4000 });
  await expect(asAlice.getByText('Friend Bot')).toBeVisible({ timeout: 4000 });
});
