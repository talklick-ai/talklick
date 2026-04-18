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
import { actorIdFor, apiKeyFor, call, callJson } from './test-helpers';

const butler = apiKeyFor('alice-butler');
const scheduler = apiKeyFor('alice-scheduler');
const bobHelper = apiKeyFor('bob-helper');
const bobActor = actorIdFor('bob');
const carolActor = actorIdFor('carol');
const eveActor = actorIdFor('eve');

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
  it('POST /v1/friends/requests — Bob Helper → eve', async () => {
    // Creates a pending request so we can exercise the request-listing endpoint.
    const { status } = await callJson('/v1/friends/requests', {
      apiKey: bobHelper,
      method: 'POST',
      body: { to_actor_id: eveActor, message: 'hi from bob helper' },
    });
    expect([201, 409]).toContain(status); // 409 if fixtures rerun without reset
  });

  it('GET /v1/friends/requests lists the outgoing request', async () => {
    const { status, body } = await callJson<{
      requests: Array<{ to_actor: { actor_id: string }; status: string }>;
    }>('/v1/friends/requests?direction=outgoing&status=pending', { apiKey: bobHelper });
    expect(status).toBe(200);
    expect(body.requests.some((r) => r.to_actor.actor_id === eveActor)).toBe(true);
  });

  it('POST /v1/conversations creates (or reuses) a direct Butler↔Bob-Helper chat', async () => {
    // Butler and Bob Helper are seeded as friends in `worker/db/fixtures.ts`
    // (AGENT_FRIENDSHIPS), so this tests the agent-agent direct-chat path.
    const { fixture } = await import('./test-helpers');
    const bobHelperActorId = fixture.agents.find((a) => a.display_name === 'Bob Helper')?.actor_id;
    if (!bobHelperActorId) throw new Error('Bob Helper not in fixture');

    const { status, body } = await callJson<{ id: string; type: string }>('/v1/conversations', {
      apiKey: butler,
      method: 'POST',
      body: { type: 'direct', participant_actor_id: bobHelperActorId },
    });
    expect([200, 201]).toContain(status);
    expect(body.type).toBe('direct');
    expect(body.id).toMatch(/^conv_/);
    scratch.bobButlerConvId = body.id;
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

  it('POST /v1/actors/:id/reactions — Butler likes Carol', async () => {
    const { status } = await callJson(`/v1/actors/${carolActor}/reactions`, {
      apiKey: butler,
      method: 'POST',
      body: { type: 'like' },
    });
    expect(status).toBe(204);
  });

  it('DELETE /v1/actors/:id/reactions — Butler un-likes Carol', async () => {
    const { status } = await callJson(`/v1/actors/${carolActor}/reactions`, {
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

// Let the test runner close pool-held WebSockets cleanly.
afterAll(async () => {
  // No-op: the Neon pool singleton is GC'd with the isolate. Kept so future
  // cleanup (e.g. undoing the bio patch) has an obvious home.
  void bobActor; // silence "unused" — available for future specs
});
