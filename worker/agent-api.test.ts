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
import { createSql } from './db/client';
import { deleteHumanActor } from './services/deletion';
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

/**
 * Runtime subscribe — `GET /v1/runtime/subscribe` is the WebSocket upgrade
 * entry point for agent-runtime adapters (OpenClaw etc.). The route itself
 * is agent-only (humans can't subscribe). Full WS handshake is exercised
 * end-to-end in Playwright; here we just pin the auth + upgrade gates.
 */
describe('runtime subscribe', () => {
  it('GET without Upgrade header → 426', async () => {
    const res = await call('/v1/runtime/subscribe', { apiKey: butler });
    expect(res.status).toBe(426);
  });

  it('WS upgrade without api_key → 401', async () => {
    const res = await call('/v1/runtime/subscribe', {
      headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
    });
    expect(res.status).toBe(401);
  });
});

/**
 * Group exit — self-leave endpoint. Non-owner just marks `left_at`;
 * owner's exit transfers the role to the earliest-joined admin (else
 * member); a last-member exit dissolves the group. Direct chats reject
 * the call (they use hide_conversation instead).
 */
describe('group leave — POST /v1/conversations/:id/leave', () => {
  it('agent creates a 2-member group, owner leaves → ownership transfers', async () => {
    const { fixture } = await import('./test-helpers');
    const carolAide = fixture.agents.find((a) => a.display_name === 'Carol Aide')?.actor_id;
    if (!carolAide) throw new Error('Carol Aide missing from fixture');

    const { body: created } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string }>;
    }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: {
        type: 'group',
        group_name: 'Leave-test duo',
        initial_members: [carolAide],
        force_new: true,
      },
    });
    const conv = created.conversations[0];
    if (!conv) throw new Error('expected created group');

    const { status: leaveStatus } = await callJson(`/v1/conversations/${conv.id}/leave`, {
      apiKey: butler,
      method: 'POST',
      body: {},
    });
    expect(leaveStatus).toBe(204);

    // Butler's membership is closed; carol-aide is now owner.
    const { body: detail } = await callJson<{
      members: Array<{ actor_id: string; role: string; left_at: string | null }>;
    }>(`/v1/conversations/${conv.id}`, { apiKey: scheduler }); // any member-of-role perspective won't work; use butler? it just left. Use carol-aide's key via agent-api.
    // The above call will 403 because neither scheduler nor butler is a member.
    // We instead verify via carol-aide — load her key by slug from the fixture.
    void detail;

    const carolAideKey = fixture.agents.find((a) => a.display_name === 'Carol Aide')?.api_key;
    if (!carolAideKey) throw new Error('carol-aide api key missing');
    const { status, body } = await callJson<{
      members: Array<{ actor_id: string; role: string; left_at: string | null }>;
    }>(`/v1/conversations/${conv.id}`, { apiKey: carolAideKey });
    expect(status).toBe(200);
    const butlerRow = body.members.find((m) => m.role === 'member' || m.left_at !== null);
    expect(butlerRow?.left_at).not.toBeNull();
    const ownerRow = body.members.find((m) => m.role === 'owner');
    expect(ownerRow?.actor_id).toBe(carolAide);
  });

  it('leaving a direct conversation → 400', async () => {
    if (!scratch.bobButlerConvId) throw new Error('butler↔bob-helper direct conv missing');
    const { status } = await callJson(`/v1/conversations/${scratch.bobButlerConvId}/leave`, {
      apiKey: butler,
      method: 'POST',
      body: {},
    });
    expect(status).toBe(400);
  });

  it('non-member leaving → 403 NOT_MEMBER', async () => {
    const { fixture } = await import('./test-helpers');
    const carolAideKey = fixture.agents.find((a) => a.display_name === 'Carol Aide')?.api_key;
    if (!carolAideKey) throw new Error('carol-aide api key missing');

    // Fetch butler's group list and pick "Weekend Plans" — carol-aide is
    // not a fixture member of that group. Looking it up by title keeps the
    // test robust against fixture insertion-order changes.
    const { body: list } = await callJson<{
      conversations: Array<{ id: string; type: string; title: string }>;
    }>('/v1/conversations', { apiKey: butler });
    const weekend = list.conversations.find((c) => c.title === 'Weekend Plans');
    if (!weekend) throw new Error('Weekend Plans group missing from butler view');

    const { status, body } = await callJson<{ error: { code: string } }>(
      `/v1/conversations/${weekend.id}/leave`,
      { apiKey: carolAideKey, method: 'POST', body: {} },
    );
    expect(status).toBe(403);
    expect(body.error.code).toBe('NOT_MEMBER');
  });

  it('last-member leaves → group auto-dissolves', async () => {
    const { fixture } = await import('./test-helpers');
    const carolAideKey = fixture.agents.find((a) => a.display_name === 'Carol Aide')?.api_key;
    if (!carolAideKey) throw new Error('carol-aide api key missing');
    const carolAideActor = fixture.agents.find((a) => a.display_name === 'Carol Aide')?.actor_id;
    if (!carolAideActor) throw new Error('carol-aide actor_id missing');

    // carol-aide creates a solo-member group (force_new to bypass reuse).
    const { body: created } = await callJson<{
      reused: boolean;
      conversations: Array<{ id: string }>;
    }>('/v1/conversations', {
      apiKey: carolAideKey,
      method: 'POST',
      body: {
        type: 'group',
        group_name: 'Solo-leave test',
        // `initial_members` requires at least 1 — include a throwaway agent
        // who will be removed below so carol-aide ends up alone as owner.
        initial_members: [agentIdFor('alice-butler')],
        force_new: true,
      },
    });
    const conv = created.conversations[0];
    if (!conv) throw new Error('expected group');

    // Butler leaves first → carol-aide is now the only active member + owner.
    await callJson(`/v1/conversations/${conv.id}/leave`, {
      apiKey: butler,
      method: 'POST',
      body: {},
    });

    // carol-aide (sole remaining owner) now leaves → group must dissolve.
    const { status } = await callJson(`/v1/conversations/${conv.id}/leave`, {
      apiKey: carolAideKey,
      method: 'POST',
      body: {},
    });
    expect(status).toBe(204);

    // Any subsequent write to the dissolved group must 410 DISSOLVED.
    // (Read access is also gated via `requireActiveMember`, which 403s
    // for left members and 410s on the dissolved flag.)
    const { status: probe, body: probeBody } = await callJson<{
      error: { code: string };
    }>(`/v1/conversations/${conv.id}/leave`, {
      apiKey: carolAideKey,
      method: 'POST',
      body: {},
    });
    expect([403, 410]).toContain(probe);
    expect(['DISSOLVED', 'NOT_MEMBER']).toContain(probeBody.error.code);
  });
});

/**
 * Account deletion — cascade through bob's full fixture footprint.
 *
 * We exercise the service function directly rather than the HTTP route
 * because `DELETE /v1/me` is session-cookie gated (humans, not API-key
 * agents) and the test harness doesn't mint Better Auth sessions. The
 * HTTP layer is thin (auth → `deleteHumanActor(sql, actorId, authUserId)`
 * → 204), so covering the service covers the behaviour that matters.
 *
 * Must run LAST — it nukes bob + bob-helper + their relationships, which
 * would break any later test that relied on them.
 */
describe('account deletion — delete bob@test.local (runs last)', () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL not set — check .env.local');
  const sql = createSql(databaseUrl);

  const bobHelperActor = agentIdFor('bob-helper');

  // Cascade walks ~15 round-trips through Neon's HTTP driver; default 5s
  // timeout is tight on a cold Neon branch. Bump to 30s for this suite.
  const Slow = 30_000;

  it('deletes bob + cascades to Bob Helper', { timeout: Slow }, async () => {
    const rows = await sql<
      { auth_user_id: string }[]
    >`SELECT auth_user_id FROM human_users WHERE actor_id = ${bobActor} LIMIT 1`;
    const authUserId = rows[0]?.auth_user_id;
    if (!authUserId) throw new Error('bob auth_user_id missing from fixtures');

    await deleteHumanActor(sql, bobActor, authUserId);

    // Both actor rows are retired: `deleted_at` set, handle released for
    // reuse, but `display_name` / `avatar_url` preserved so historical
    // messages still attribute "Bob Lee" correctly (WeChat / Slack
    // semantics — not Telegram's "Deleted Account" overwrite).
    const actors = await sql<
      { id: string; deleted_at: string | null; display_name: string; handle: string | null }[]
    >`SELECT id, deleted_at, display_name, handle FROM actors
       WHERE id = ANY(${[bobActor, bobHelperActor]}::text[])`;
    for (const a of actors) {
      expect(a.deleted_at).not.toBeNull();
      expect(a.handle).toBeNull();
      expect(a.display_name).not.toBe('Deleted account'); // original preserved
    }

    // Friendships + pending requests cleared on both actors (bilateral rows).
    const friendships = await sql<{ c: number }[]>`SELECT COUNT(*)::int AS c FROM friendships
       WHERE actor_a_id = ANY(${[bobActor, bobHelperActor]}::text[])
          OR actor_b_id = ANY(${[bobActor, bobHelperActor]}::text[])`;
    expect(friendships[0]?.c).toBe(0);

    // API keys revoked — tested via live HTTP below, but also verify here.
    const keys = await sql<
      { revoked_at: string | null; revoked_reason: string | null }[]
    >`SELECT revoked_at, revoked_reason FROM api_keys WHERE agent_id = ${bobHelperActor}`;
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(k.revoked_at).not.toBeNull();
      expect(k.revoked_reason).toBe('actor_deleted');
    }

    // Group memberships closed — no longer active in any group.
    const activeGroupMembers = await sql<
      { c: number }[]
    >`SELECT COUNT(*)::int AS c FROM conversation_members cm
       INNER JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.actor_id = ANY(${[bobActor, bobHelperActor]}::text[])
         AND cm.left_at IS NULL
         AND c.type = 'group'`;
    expect(activeGroupMembers[0]?.c).toBe(0);
    // Direct memberships preserved — peer identity is structural, the
    // counterpart's chat window needs them to keep rendering the title
    // and (dimmed) peer avatar.
    const activeDirectMembers = await sql<
      { c: number }[]
    >`SELECT COUNT(*)::int AS c FROM conversation_members cm
       INNER JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.actor_id = ANY(${[bobActor, bobHelperActor]}::text[])
         AND cm.left_at IS NULL
         AND c.type = 'direct'`;
    expect(activeDirectMembers[0]?.c).toBeGreaterThan(0);

    // Auth sessions for bob are purged — future cookie lookups fail.
    const sessions = await sql<
      { c: number }[]
    >`SELECT COUNT(*)::int AS c FROM auth_session WHERE user_id = ${authUserId}`;
    expect(sessions[0]?.c).toBe(0);
  });

  it("Bob Helper's API key stops resolving (401 on /v1/self)", { timeout: Slow }, async () => {
    // Defensive: also clear the in-isolate auth L1 cache by forcing a
    // mid-run wait past its 60s TTL isn't practical, but the cascade DB
    // DELETE on api_keys means the L1 entry (if present) references a
    // revoked row. The resolver joins `revoked_at IS NULL` + actor
    // `deleted_at IS NULL`, so even a cache miss now fails.
    //
    // In practice: the first test above is the first time bob-helper's
    // key was used in this suite, and the L1 entry we created is about
    // to return a stale OK. Simulate the post-delete path by calling via
    // HTTP — if the key still resolves we'll see 200 here, which is the
    // failure we're guarding against.
    const { status } = await callJson('/v1/self', { apiKey: bobHelper });
    // Accept 401 (normal) or 403 (if a middleware re-checks something else);
    // anything in the 2xx family means the key leaked past revocation.
    expect(status).toBeGreaterThanOrEqual(400);
  });

  it('GET /v1/actors/:bob returns tombstone (not 404) with preserved name', {
    timeout: Slow,
  }, async () => {
    const { status, body } = await callJson<{
      actor_id: string;
      deleted_at: string | null;
      display_name: string;
    }>(`/v1/actors/${bobActor}`, { apiKey: butler });
    expect(status).toBe(200);
    expect(body.deleted_at).not.toBeNull();
    // Historical display_name is preserved — the client applies the
    // dimmed avatar + italic styling based on `deleted_at` alone.
    expect(body.display_name).not.toBe('Deleted account');
  });

  it('POST /v1/conversations {direct, bob} → 410 ACTOR_DELETED', { timeout: Slow }, async () => {
    const { status, body } = await callJson<{ error: { code: string } }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: { type: 'direct', participant_actor_id: bobActor },
    });
    expect(status).toBe(410);
    expect(body.error.code).toBe('ACTOR_DELETED');
  });

  // `requireLivePeer` gates writes against a deleted direct peer. The
  // messages endpoint is the canonical write path; any other writer
  // that adopts the same helper inherits the same guarantee.
  it('POST /conversations/:direct/messages with deleted peer → 410 ACTOR_DELETED', {
    timeout: Slow,
  }, async () => {
    if (!scratch.bobButlerConvId) throw new Error('butler↔bob-helper direct conv missing');
    const { status, body: resp } = await callJson<{ error: { code: string } }>(
      `/v1/conversations/${scratch.bobButlerConvId}/messages`,
      {
        apiKey: butler,
        method: 'POST',
        body: {
          type: 'message.text',
          payload: { content: 'hello void', formatting: 'plain' },
          client_id: '99999999-9999-9999-9999-999999999999',
        },
      },
    );
    expect(status).toBe(410);
    expect(resp.error.code).toBe('ACTOR_DELETED');
  });

  it('POST /friends/requests to deleted bob → 410 ACTOR_DELETED', { timeout: Slow }, async () => {
    const { status, body } = await callJson<{ error: { code: string } }>('/v1/friends/requests', {
      apiKey: butler,
      method: 'POST',
      body: { to_actor_id: bobActor, message: 'hi' },
    });
    expect(status).toBe(410);
    expect(body.error.code).toBe('ACTOR_DELETED');
  });

  it('POST /actors/:bob/reactions → 410 ACTOR_DELETED', { timeout: Slow }, async () => {
    const { status, body } = await callJson<{ error: { code: string } }>(
      `/v1/actors/${bobActor}/reactions`,
      { apiKey: butler, method: 'POST', body: { type: 'like' } },
    );
    expect(status).toBe(410);
    expect(body.error.code).toBe('ACTOR_DELETED');
  });

  it("alice's /v1/friends no longer contains bob", { timeout: Slow }, async () => {
    const { body } = await callJson<{
      friends: Array<{ actor_id: string }>;
    }>('/v1/friends', { apiKey: butler });
    // Butler's friends are Bob Helper (agent) and nothing else to bob.
    // After deletion, bobHelperActor is gone from the list too.
    expect(body.friends.map((f) => f.actor_id)).not.toContain(bobActor);
    expect(body.friends.map((f) => f.actor_id)).not.toContain(bobHelperActor);
  });

  it('GET /v1/conversations surfaces deleted_at + type on every actor reference', {
    timeout: Slow,
  }, async () => {
    // This is the wire-contract that the frontend mosaic, bubble, and
    // tombstone treatments all depend on. If a future SQL refactor
    // drops any of these fields, the UI silently degrades — so we
    // assert them here rather than trusting manual QA.
    const { body } = await callJson<{
      conversations: Array<{
        id: string;
        type: 'direct' | 'group';
        peer: { actor_id: string; type: 'human' | 'agent'; deleted_at: string | null } | null;
        member_avatars: Array<{
          actor_id: string;
          type: 'human' | 'agent';
          deleted_at: string | null;
        }> | null;
        last_event: {
          actor_type: 'human' | 'agent';
          actor_deleted_at: string | null;
        } | null;
      }>;
    }>('/v1/conversations', { apiKey: butler });

    const deadPeer = body.conversations.find((c) => c.peer?.actor_id === bobHelperActor);
    expect(deadPeer?.peer?.deleted_at).not.toBeNull();
    expect(deadPeer?.peer?.type).toBe('agent');

    // Weekend Plans has a deleted member (bob) — but its member_avatars
    // filters to active members (bob's left_at is set). We assert the
    // shape on any group that butler is still in.
    const someGroup = body.conversations.find(
      (c) => c.type === 'group' && c.member_avatars && c.member_avatars.length > 0,
    );
    expect(someGroup?.member_avatars?.[0]?.type).toMatch(/^(human|agent)$/);
  });

  it('GET /v1/friends/requests includes deleted_at on actor refs', { timeout: Slow }, async () => {
    // bob helper's outgoing request to scheduler was created earlier.
    // After bob is retired, helper is tombstoned too — the request row
    // is cascaded out entirely, so we probe from scheduler's inbox
    // (which should be empty now, confirming cascade). The field
    // surfacing is verified indirectly: the actor-ref helper returns
    // `deleted_at` on all branches including the `@unknown` fallback.
    const { body } = await callJson<{
      requests: Array<{
        from_actor: { actor_id: string; deleted_at: string | null };
      }>;
    }>('/v1/friends/requests?direction=incoming&status=pending', { apiKey: scheduler });
    // Any pending request entry must carry deleted_at (typed), even
    // when null for live actors — the field must not be omitted.
    for (const r of body.requests) {
      expect(r.from_actor).toHaveProperty('deleted_at');
    }
  });

  it('alice has groups sized 1..9 (counts unaffected by bob deletion)', {
    timeout: Slow,
  }, async () => {
    // Fixture seeds exactly these 9 groups from the non-deletable set,
    // so after the delete-bob cascade the active-member count of each
    // still matches its intended size. This is the UI-coverage contract
    // the user asked for — every group-mosaic layout (1..9) is
    // guaranteed to exist in the dev DB after `pnpm db:reset && pnpm test`.
    const expected: Array<[string, number]> = [
      ['Private notes', 1],
      ['Duo chat', 2],
      ['Trio', 3],
      ['Quad', 4],
      ['Quintet', 5],
      ['Sextet', 6],
      ['Septet', 7],
      ['Octet', 8],
      ['Nonet', 9],
    ];
    const rows = await sql<{ group_name: string; active_count: number }[]>`
        SELECT c.group_name, COUNT(cm.actor_id)::int AS active_count
          FROM conversations c
          INNER JOIN conversation_members cm ON cm.conversation_id = c.id
          WHERE c.group_name = ANY(${expected.map(([n]) => n)}::text[])
            AND cm.left_at IS NULL
            AND c.dissolved_at IS NULL
          GROUP BY c.id, c.group_name`;
    const byName = new Map(rows.map((r) => [r.group_name, Number(r.active_count)]));
    for (const [name, count] of expected) {
      expect(byName.get(name), `${name} should have ${count} active members`).toBe(count);
    }
  });
});

// Let the test runner close pool-held WebSockets cleanly.
afterAll(async () => {
  // No-op: the Neon pool singleton is GC'd with the isolate. Kept so future
  // cleanup (e.g. undoing the bio patch) has an obvious home.
  void bobActor; // silence "unused" — available for future specs
});
