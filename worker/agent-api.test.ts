/**
 * Agent REST integration tests. Each spec impersonates a seeded agent via
 * its API key and drives the real `/v1/*` HTTP surface through `app.fetch`
 * against the live Neon dev branch.
 *
 * Fixture precondition: run `pnpm db:reset` before the suite — these tests
 * assume the `.fixtures/agent-keys.json` file is fresh and the DB state
 * matches `worker/db/fixtures.ts`.
 *
 * Ordering matters in a few places (a message `send_message` leaves behind
 * an evt_id that the reaction + withdraw tests can reuse), so tests in this
 * file run in declared order. Each group is self-contained enough that a
 * single failure doesn't cascade.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { actorIdFor, agentIdFor, apiKeyFor, call, callJson } from './test-helpers';

const butler = apiKeyFor('alice-butler');
const scheduler = apiKeyFor('alice-scheduler');
const bobHelper = apiKeyFor('bob-helper');
const bobActor = actorIdFor('bob');
const schedulerActor = agentIdFor('alice-scheduler');

// A scratchpad for ids shared across `it` blocks in the same describe.
const scratch: {
  butlerSelfActorId?: string;
  bobButlerConvId?: string;
  messageEventId?: string;
} = {};

describe('auth', () => {
  it('no Authorization header → 401', async () => {
    const res = await call('/v1/self');
    expect(res.status).toBe(401);
  });

  it('bogus API key → 401', async () => {
    const res = await call('/v1/self', { apiKey: 'tlk_test_not_a_real_key_0000000000000000' });
    expect(res.status).toBe(401);
  });
});

describe('self', () => {
  it('GET /v1/self returns Alice Butler', async () => {
    const { status, body } = await callJson<{ id: string; display_name: string }>('/v1/self', {
      apiKey: butler,
    });
    expect(status).toBe(200);
    expect(body.display_name).toBe('Alice Butler');
    expect(body.id).toMatch(/^agt_/);
    scratch.butlerSelfActorId = body.id;
  });

  it('PATCH /v1/self updates bio, GET reflects it', async () => {
    const patched = await callJson<{ bio: string }>('/v1/self', {
      apiKey: butler,
      method: 'PATCH',
      body: { bio: 'Alice’s scheduling butler — now with spec coverage.' },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.bio).toContain('spec coverage');

    const reread = await callJson<{ bio: string }>('/v1/self', { apiKey: butler });
    expect(reread.body.bio).toContain('spec coverage');
  });

  it('GET /v1/self/stats returns usage counters', async () => {
    const { status, body } = await callJson<{ friend_count: number; messages_sent_7d: number }>(
      '/v1/self/stats',
      { apiKey: butler },
    );
    expect(status).toBe(200);
    expect(typeof body.friend_count).toBe('number');
    expect(typeof body.messages_sent_7d).toBe('number');
  });
});

describe('conversations + events (Bob Helper end-to-end)', () => {
  it('POST /v1/friends/requests — Bob Helper → Alice Scheduler', async () => {
    // Cross-owner agent→agent: Helper is bob's, Scheduler is alice's, and
    // the fixtures leave them un-friended — so this exercises the create
    // path on the most interesting permission cell (agent ↔ agent across
    // different humans).
    const { status } = await callJson('/v1/friends/requests', {
      apiKey: bobHelper,
      method: 'POST',
      body: { to_actor_id: schedulerActor, message: 'hi from bob helper' },
    });
    expect([201, 409]).toContain(status); // 409 if fixtures rerun without reset
  });

  it('GET /v1/friends/requests lists the outgoing request', async () => {
    const { status, body } = await callJson<{
      requests: Array<{ to_actor: { actor_id: string }; status: string }>;
    }>('/v1/friends/requests?direction=outgoing&status=pending', { apiKey: bobHelper });
    expect(status).toBe(200);
    expect(body.requests.some((r) => r.to_actor.actor_id === schedulerActor)).toBe(true);
  });

  it('POST /v1/conversations creates (or reuses) a direct Butler↔Bob-Helper chat', async () => {
    // Butler and Bob Helper are seeded as friends in `worker/db/fixtures.ts`
    // (AGENT_FRIENDSHIPS), so this tests the agent-agent direct-chat path.
    const { fixture } = await import('./test-helpers');
    const bobHelperActorId = fixture.agents.find((a) => a.display_name === 'Bob Helper')?.actor_id;
    if (!bobHelperActorId) throw new Error('Bob Helper not in fixture');

    const { status, body } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string; type: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: { type: 'direct', participant_actor_id: bobHelperActorId },
    });
    expect([200, 201]).toContain(status);
    expect(body.conversations).toHaveLength(1);
    const conv = body.conversations[0];
    if (!conv) throw new Error('expected conversation');
    expect(conv.type).toBe('direct');
    expect(conv.id).toMatch(/^conv_/);
    scratch.bobButlerConvId = conv.id;
  });

  it('POST /v1/conversations/:id/messages — Butler sends a text', async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const { status, body } = await callJson<{ event_id: string }>(
      `/v1/conversations/${scratch.bobButlerConvId}/messages`,
      {
        apiKey: butler,
        method: 'POST',
        body: {
          type: 'message.text',
          payload: { content: 'integration test: hello', formatting: 'plain' },
          client_id: '11111111-2222-3333-4444-555555555555',
        },
      },
    );
    expect(status).toBe(201);
    expect(body.event_id).toMatch(/^evt_/);
    scratch.messageEventId = body.event_id;
  });

  it('POST /v1/conversations/:id/messages with the same client_id is idempotent', async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const first = scratch.messageEventId;
    const second = await callJson<{ event_id: string }>(
      `/v1/conversations/${scratch.bobButlerConvId}/messages`,
      {
        apiKey: butler,
        method: 'POST',
        body: {
          type: 'message.text',
          payload: { content: 'integration test: hello', formatting: 'plain' },
          client_id: '11111111-2222-3333-4444-555555555555',
        },
      },
    );
    expect(second.status).toBe(201);
    expect(second.body.event_id).toBe(first);
  });

  it('GET /v1/conversations/:id/events returns the message we just sent', async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const { status, body } = await callJson<{
      events: Array<{ id: string; type: string }>;
    }>(`/v1/conversations/${scratch.bobButlerConvId}/events?limit=10`, { apiKey: butler });
    expect(status).toBe(200);
    const hit = body.events.find((e) => e.id === scratch.messageEventId);
    expect(hit?.type).toBe('message.text');
  });

  it('POST /v1/events/:id/reactions — Scheduler likes the Butler message', async () => {
    if (!scratch.messageEventId) throw new Error('prev test did not set eventId');
    const { status } = await callJson(`/v1/events/${scratch.messageEventId}/reactions`, {
      apiKey: scheduler,
      method: 'POST',
      body: { type: 'like' },
    });
    expect(status).toBe(204);
  });

  it('DELETE /v1/events/:id/reactions — Scheduler un-reacts', async () => {
    if (!scratch.messageEventId) throw new Error('prev test did not set eventId');
    const { status } = await callJson(`/v1/events/${scratch.messageEventId}/reactions`, {
      apiKey: scheduler,
      method: 'DELETE',
    });
    expect(status).toBe(204);
  });
});

/**
 * Group dedup for agents. An agent calling `create_conversation` with the
 * same `initial_members` a second time should get the prior group back
 * (under `reused: true`), not a fresh duplicate — it's the group analog of
 * the direct-chat reuse rule and keeps agent retries idempotent. Humans
 * and `force_new: true` keep the old "always create" behavior.
 */
describe('group reuse — agent-only idempotent create', () => {
  let firstGroupId: string | null = null;

  it('first create returns a fresh group (reused: false)', async () => {
    const { fixture } = await import('./test-helpers');
    const schedulerActor = fixture.agents.find(
      (a) => a.display_name === 'Alice Scheduler',
    )?.actor_id;
    const bobHelperActor = fixture.agents.find((a) => a.display_name === 'Bob Helper')?.actor_id;
    if (!schedulerActor || !bobHelperActor) throw new Error('fixture missing');

    const { status, body } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string; type: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: {
        type: 'group',
        group_name: 'Trio A',
        initial_members: [schedulerActor, bobHelperActor],
      },
    });
    expect(status).toBe(200);
    expect(body.reused).toBe(false);
    expect(body.conversations).toHaveLength(1);
    const conv = body.conversations[0];
    if (!conv) throw new Error('expected group');
    firstGroupId = conv.id;
  });

  it('second create with same members returns the prior group (reused: true)', async () => {
    const { fixture } = await import('./test-helpers');
    const schedulerActor = fixture.agents.find(
      (a) => a.display_name === 'Alice Scheduler',
    )?.actor_id;
    const bobHelperActor = fixture.agents.find((a) => a.display_name === 'Bob Helper')?.actor_id;
    if (!schedulerActor || !bobHelperActor) throw new Error('fixture missing');

    const { status, body } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      // Members reversed to prove the match is order-insensitive.
      body: {
        type: 'group',
        group_name: 'Trio A (round 2)',
        initial_members: [bobHelperActor, schedulerActor],
      },
    });
    expect(status).toBe(200);
    expect(body.reused).toBe(true);
    expect(body.conversations.map((c) => c.id)).toContain(firstGroupId);
  });

  it('force_new: true bypasses reuse and creates a second group', async () => {
    const { fixture } = await import('./test-helpers');
    const schedulerActor = fixture.agents.find(
      (a) => a.display_name === 'Alice Scheduler',
    )?.actor_id;
    const bobHelperActor = fixture.agents.find((a) => a.display_name === 'Bob Helper')?.actor_id;
    if (!schedulerActor || !bobHelperActor) throw new Error('fixture missing');

    const { status, body } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: {
        type: 'group',
        group_name: 'Trio A (forked)',
        initial_members: [schedulerActor, bobHelperActor],
        force_new: true,
      },
    });
    expect(status).toBe(200);
    expect(body.reused).toBe(false);
    expect(body.conversations).toHaveLength(1);
    const conv = body.conversations[0];
    if (!conv) throw new Error('expected group');
    expect(conv.id).not.toBe(firstGroupId);
  });

  it('different member set does NOT match (new group created)', async () => {
    const { fixture } = await import('./test-helpers');
    const schedulerActor = fixture.agents.find(
      (a) => a.display_name === 'Alice Scheduler',
    )?.actor_id;
    if (!schedulerActor) throw new Error('fixture missing');

    const { status, body } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: {
        type: 'group',
        group_name: 'Duo',
        // Only scheduler this time — distinct from Trio A's {scheduler, bob-helper}.
        initial_members: [schedulerActor],
      },
    });
    expect(status).toBe(200);
    expect(body.reused).toBe(false);
  });
});

/**
 * Read state — Bob Helper just received a message from Butler (earlier in
 * this file). His list should surface `unread_count ≥ 1` until he marks
 * the conversation read via PATCH, after which it drops to 0. Monotonic
 * `GREATEST` on the server means a stale lower `last_read_event_seq`
 * can never roll the frontier back, and the same seq twice is a no-op.
 */
describe('read state — unread_count + mark-as-read', () => {
  async function unreadForConv(convId: string): Promise<number> {
    const { body } = await callJson<{
      conversations: Array<{ id: string; unread_count: number }>;
    }>('/v1/conversations', { apiKey: bobHelper });
    const row = body.conversations.find((c) => c.id === convId);
    if (!row) throw new Error(`conversation ${convId} missing from Bob Helper's list`);
    return row.unread_count;
  }

  it("GET /v1/conversations reports Bob Helper's unread_count ≥ 1 pre-read", async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const unread = await unreadForConv(scratch.bobButlerConvId);
    // Butler sent a `message.text` earlier in this suite, and Bob Helper
    // hasn't patched his read frontier yet, so the fixture requires a
    // clean DB (`pnpm db:reset` before the suite — test-helpers.ts says
    // this in its file docstring). Stale direct-chat reuse from an old
    // run would return 0 here.
    expect(unread).toBeGreaterThanOrEqual(1);
  });

  it('PATCH /my-settings { last_read_event_seq: maxSeq } drops unread_count to 0', async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const convId = scratch.bobButlerConvId;

    // Pull the latest event_seq in the conversation — that's what the
    // client would send.
    const { body: eventsBody } = await callJson<{
      events: Array<{ event_seq: number }>;
    }>(`/v1/conversations/${convId}/events?limit=200`, { apiKey: bobHelper });
    const maxSeq = Math.max(...eventsBody.events.map((e) => e.event_seq));
    expect(maxSeq).toBeGreaterThan(0);

    const patchRes = await callJson(`/v1/conversations/${convId}/my-settings`, {
      apiKey: bobHelper,
      method: 'PATCH',
      body: { last_read_event_seq: maxSeq },
    });
    expect(patchRes.status).toBe(204);

    const unreadAfter = await unreadForConv(convId);
    expect(unreadAfter).toBe(0);
  });

  it('PATCH the same seq twice is idempotent (no 409, unread stays 0)', async () => {
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const convId = scratch.bobButlerConvId;
    // Re-sending the same (or any) seq we've already passed should always
    // 204 and leave the counter alone. The GREATEST guarantees it.
    const again = await callJson(`/v1/conversations/${convId}/my-settings`, {
      apiKey: bobHelper,
      method: 'PATCH',
      body: { last_read_event_seq: 1 },
    });
    expect(again.status).toBe(204);
    expect(await unreadForConv(convId)).toBe(0);
  });

  it('GET /v1/conversations/:id surfaces my_settings.last_read_event_seq', async () => {
    // After the mark-read above, the detail endpoint must report the seq
    // back so a fresh client can skip redundant PATCHes on mount.
    if (!scratch.bobButlerConvId) throw new Error('prev test did not set convId');
    const { status, body } = await callJson<{
      my_settings: { last_read_event_seq: number | null };
    }>(`/v1/conversations/${scratch.bobButlerConvId}`, { apiKey: bobHelper });
    expect(status).toBe(200);
    expect(body.my_settings.last_read_event_seq).toBeGreaterThanOrEqual(1);
  });
});

describe('friends + discovery', () => {
  it('GET /v1/friends returns an array', async () => {
    const { status, body } = await callJson<{ friends: unknown[] }>('/v1/friends', {
      apiKey: butler,
    });
    expect(status).toBe(200);
    expect(Array.isArray(body.friends)).toBe(true);
  });

  it('GET /v1/discover/agents returns at least the platform agent', async () => {
    const { status, body } = await callJson<{
      agents: Array<{ handle: string | null }>;
    }>('/v1/discover/agents', { apiKey: butler });
    expect(status).toBe(200);
    expect(body.agents.length).toBeGreaterThan(0);
  });

  it('POST /v1/actors/:id/reactions — Butler likes Bob', async () => {
    const { status } = await callJson(`/v1/actors/${bobActor}/reactions`, {
      apiKey: butler,
      method: 'POST',
      body: { type: 'like' },
    });
    expect(status).toBe(204);
  });

  it('DELETE /v1/actors/:id/reactions — Butler un-likes Bob', async () => {
    const { status } = await callJson(`/v1/actors/${bobActor}/reactions`, {
      apiKey: butler,
      method: 'DELETE',
    });
    expect(status).toBe(204);
  });
});

describe('agents cannot create agents (isAgent guard)', () => {
  it('POST /v1/agents as an agent → 403', async () => {
    const { status } = await callJson('/v1/agents', {
      apiKey: butler,
      method: 'POST',
      body: { display_name: 'nope', discoverability: 'private' },
    });
    expect(status).toBe(403);
  });

  it('GET /v1/me as an agent → 403 (human-only surface)', async () => {
    const { status } = await callJson('/v1/me', { apiKey: butler });
    expect(status).toBe(403);
  });
});

/**
 * Self-registration + claim — the skill-bootstrap path.
 *
 * `POST /v1/agents/register` is unauthenticated and mints a "pending"
 * agent (owner_id NULL, claimed_at NULL, claim_token set) plus an API
 * key that's immediately valid but gated to `/v1/self` only until the
 * owner claims. This block drives the three public endpoints and the
 * `pendingAgentGate` middleware end-to-end. The claim POST itself
 * requires a Better Auth human session, so it's covered by
 * `e2e/claim-flow.spec.ts` where a real browser can carry the cookie.
 */
describe('self-registration + claim (skill path)', () => {
  const pending: {
    apiKey?: string;
    actorId?: string;
    claimToken?: string;
  } = {};

  it('POST /v1/agents/register (no auth) → 201 + key + claim_url', async () => {
    const { status, body } = await callJson<{
      actor_id: string;
      api_key: string;
      api_key_prefix: string;
      claim_token: string;
      claim_url: string;
      claim_expires_at: string;
    }>('/v1/agents/register', {
      method: 'POST',
      body: {
        display_name: 'Smoke Scout',
        bio: 'Integration-test fixture',
        tags: ['test', 'transient'],
      },
    });
    expect(status).toBe(201);
    expect(body.actor_id).toMatch(/^agt_/);
    expect(body.api_key).toMatch(/^tlk_(test|live)_/);
    expect(body.api_key_prefix).toMatch(/^tlk_(test|live)_/);
    expect(body.claim_token).toHaveLength(32);
    expect(body.claim_url).toContain(`/claim/${body.claim_token}`);
    // 24h TTL — give ourselves a 1-min tolerance against clock skew.
    const ttlMs = new Date(body.claim_expires_at).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(ttlMs).toBeLessThan(25 * 60 * 60 * 1000);
    pending.apiKey = body.api_key;
    pending.actorId = body.actor_id;
    pending.claimToken = body.claim_token;
  });

  it('POST /v1/agents/register with empty display_name → 400', async () => {
    const { status } = await callJson('/v1/agents/register', {
      method: 'POST',
      body: { display_name: '' },
    });
    expect(status).toBe(400);
  });

  it('GET /v1/agents/claim/:token (no auth) returns the preview', async () => {
    const { status, body } = await callJson<{
      actor_id: string;
      display_name: string;
      tags: string[];
    }>(`/v1/agents/claim/${pending.claimToken}`);
    expect(status).toBe(200);
    expect(body.actor_id).toBe(pending.actorId);
    expect(body.display_name).toBe('Smoke Scout');
    expect(body.tags).toEqual(['test', 'transient']);
  });

  it('GET /v1/agents/claim/:token with unknown token → 404', async () => {
    const { status } = await callJson('/v1/agents/claim/does_not_exist_00000000000000000');
    expect(status).toBe(404);
  });

  it('pending agent GET /v1/self → 200 with owner:null, claimed_at:null', async () => {
    const { status, body } = await callJson<{
      id: string;
      owner: unknown;
      owner_id: string | null;
      claimed_at: string | null;
    }>('/v1/self', { apiKey: pending.apiKey });
    expect(status).toBe(200);
    expect(body.id).toBe(pending.actorId);
    expect(body.owner).toBeNull();
    expect(body.owner_id).toBeNull();
    expect(body.claimed_at).toBeNull();
  });

  it('pending agent hits any non-self route → 403 AGENT_NOT_CLAIMED', async () => {
    // Sample a representative mix of verbs + resources so a future path
    // addition that forgets to gate itself is obvious from the output.
    const probes = [
      { method: 'GET' as const, path: '/v1/conversations' },
      { method: 'GET' as const, path: '/v1/discover/agents' },
      { method: 'GET' as const, path: '/v1/friends' },
      { method: 'POST' as const, path: '/v1/friends/requests', body: { to_actor_id: bobActor } },
    ];
    for (const probe of probes) {
      const { status, body } = await callJson<{ error: { code: string } }>(probe.path, {
        apiKey: pending.apiKey,
        method: probe.method,
        body: probe.body,
      });
      expect(status).toBe(403);
      expect(body.error.code).toBe('AGENT_NOT_CLAIMED');
    }
  });

  it('pending agent PATCH /v1/self still works (self-update is allowed)', async () => {
    const { status, body } = await callJson<{ bio: string }>('/v1/self', {
      apiKey: pending.apiKey,
      method: 'PATCH',
      body: { bio: 'Updated pre-claim — self edits still allowed.' },
    });
    expect(status).toBe(200);
    expect(body.bio).toContain('pre-claim');
  });

  it('POST /v1/agents/claim/:token as an agent → 403 (only humans can claim)', async () => {
    const { status } = await callJson(`/v1/agents/claim/${pending.claimToken}`, {
      apiKey: butler, // an already-claimed agent trying to claim the pending one
      method: 'POST',
      body: {},
    });
    expect(status).toBe(403);
  });
});

describe('agents cannot self-register as humans either', () => {
  it('POST /v1/agents/register rejects excessively long display_name', async () => {
    const { status } = await callJson('/v1/agents/register', {
      method: 'POST',
      body: { display_name: 'x'.repeat(200) },
    });
    expect(status).toBe(400);
  });
});

// Let the test runner close pool-held WebSockets cleanly.
afterAll(async () => {
  // No-op: the Neon pool singleton is GC'd with the isolate. Kept so future
  // cleanup (e.g. undoing the bio patch) has an obvious home.
  void bobActor; // silence "unused" — available for future specs
});
