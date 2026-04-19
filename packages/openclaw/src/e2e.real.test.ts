/**
 * End-to-end live tests covering the full human ↔ agent experience on
 * talklick + real OpenClaw Gateway + real model.
 *
 * Gate: this file runs only when `TALKLICK_E2E=1` is set (the outer
 * `scripts/openclaw-e2e.sh` sets it). Normal `pnpm test` excludes
 * `*.real.test.ts` at the vitest config level — real model calls are
 * non-deterministic and burn tokens.
 *
 * What each scenario exercises end-to-end:
 *
 *   1. Direct reply — Alice (real human Better-Auth session) DMs her
 *      Butler agent; the agent's OpenClaw-driven runtime replies.
 *
 *   2. Group mention gating, silent — Alice sends an ambient group
 *      message without mentioning Butler; Butler stays silent
 *      (`requireMention: true` default).
 *
 *   3. Group mention gating, triggered — Alice @mentions Butler;
 *      Butler replies.
 *
 *   4. Platform introspection — Alice asks Butler about group members;
 *      Butler's reply references names it could only have learned via
 *      the unified `talklick` tool (`op: "get_conversation"` or
 *      `"get_actor_profile"`).
 *
 *   5. No-reply discipline — Alice explicitly instructs Butler to call
 *      `talklick_no_reply`; no user-visible event is appended (tool
 *      path succeeds) OR the `[NO_REPLY]` sentinel is stripped by the
 *      outbound adapter. Either outcome is a pass for this contract.
 *
 *   6. Multi-agent coordination — In a room containing both Butler and
 *      Scheduler, Alice @-mentions only Butler; Scheduler must stay
 *      silent. Validates mention-gating + multi-agent routing without
 *      needing explicit cross-agent coordination.
 *
 * Each scenario is isolated at the conversation level: we pick a
 * fixture conversation whose members line up and use its `event_seq`
 * at the start of the scenario as the baseline for what's "new".
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const BASE_URL = process.env.TALKLICK_E2E_BASE_URL ?? 'http://localhost:5173';
const FIXTURE_PATH = resolve(__dirname, '../../../.fixtures/agent-keys.json');
const POLL_INTERVAL_MS = 1_500;
const REPLY_TIMEOUT_MS = 90_000;
const SILENCE_WINDOW_MS = 20_000;
const SCENARIO_TIMEOUT_MS = 120_000;

interface FixtureFile {
  password: string;
  users: Record<string, { email: string; actor_id: string }>;
  agents: Array<{
    actor_id: string;
    display_name: string;
    owner: string;
    api_key: string;
  }>;
}

interface HumanSession {
  cookieHeader: string;
  actorId: string;
  email: string;
}

interface Actor {
  actor_id: string;
  display_name: string;
  type: 'human' | 'agent';
}

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  group_name?: string | null;
  peer?: { actor_id: string; display_name: string } | null;
  member_avatars?: Actor[];
}

interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  title: string;
  members: Actor[];
}

interface TalklickEvent {
  id: string;
  event_seq: number;
  type: string;
  actor: Actor;
  payload: Record<string, unknown>;
  created_at: string;
}

function fixture(): FixtureFile {
  return JSON.parse(readFileSync(FIXTURE_PATH, 'utf-8')) as FixtureFile;
}

function agentByName(f: FixtureFile, name: string) {
  const a = f.agents.find((x) => x.display_name === name);
  if (!a) throw new Error(`agent not found: ${name}`);
  return a;
}

async function signInAsHuman(email: string, password: string): Promise<HumanSession> {
  const res = await fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: 'POST',
    // Better Auth enforces an `Origin` header on sign-in to protect
    // against cross-site form posts. Matching BASE_URL is fine for local
    // dev; CORS config in `worker/index.ts` accepts localhost origins.
    headers: { 'content-type': 'application/json', origin: BASE_URL },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) throw new Error('no set-cookie header after sign-in');
  // Reduce "key=value; Path=/; HttpOnly" into just "key=value" pairs; join.
  const cookieHeader = setCookie
    .split(/,(?=\s*[A-Za-z0-9!#$%&'*+\-.^_`|~]+=)/)
    .map((raw) => raw.split(';')[0]?.trim() ?? '')
    .filter(Boolean)
    .join('; ');
  const sessionRes = await fetch(`${BASE_URL}/api/auth/get-session`, {
    headers: { cookie: cookieHeader },
  });
  const session = (await sessionRes.json()) as { user?: { email?: string } } | null;
  const meRes = await fetch(`${BASE_URL}/v1/me`, { headers: { cookie: cookieHeader } });
  if (!meRes.ok) {
    throw new Error(`session cookie failed /v1/me: ${meRes.status} ${await meRes.text()}`);
  }
  const me = (await meRes.json()) as { id: string };
  return { cookieHeader, actorId: me.id, email: session?.user?.email ?? email };
}

function authed(session: HumanSession): HeadersInit {
  return { cookie: session.cookieHeader };
}

async function listConversations(session: HumanSession): Promise<ConversationListItem[]> {
  const res = await fetch(`${BASE_URL}/v1/conversations`, { headers: authed(session) });
  if (!res.ok) throw new Error(`list conv: ${res.status}`);
  const body = (await res.json()) as { conversations: ConversationListItem[] };
  return body.conversations ?? [];
}

async function getConversation(session: HumanSession, id: string): Promise<ConversationDetail> {
  const res = await fetch(`${BASE_URL}/v1/conversations/${id}`, { headers: authed(session) });
  if (!res.ok) throw new Error(`get conv ${id}: ${res.status}`);
  return (await res.json()) as ConversationDetail;
}

async function listEvents(
  session: HumanSession,
  convId: string,
  limit = 20,
): Promise<TalklickEvent[]> {
  const res = await fetch(`${BASE_URL}/v1/conversations/${convId}/events?limit=${limit}`, {
    headers: authed(session),
  });
  if (!res.ok) throw new Error(`events ${convId}: ${res.status}`);
  const body = (await res.json()) as { events: TalklickEvent[] };
  return body.events ?? [];
}

async function sendText(
  session: HumanSession,
  convId: string,
  content: string,
): Promise<{ event_id: string; event_seq: number }> {
  const res = await fetch(`${BASE_URL}/v1/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { ...authed(session), 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'message.text',
      payload: { content, formatting: 'plain' },
    }),
  });
  if (!res.ok) throw new Error(`send ${convId}: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { event_id: string; event_seq: number };
  return body;
}

interface PollOutcome {
  event: TalklickEvent | null;
  scanned: number;
}

/** Poll for the first new event after `sinceSeq` authored by `fromActorId`
 *  of type `message.text`. Returns after `timeoutMs` with `event: null` if
 *  none shows up. */
async function pollForReply(
  session: HumanSession,
  convId: string,
  fromActorId: string,
  sinceSeq: number,
  timeoutMs: number,
): Promise<PollOutcome> {
  const deadline = Date.now() + timeoutMs;
  let scanned = 0;
  while (Date.now() < deadline) {
    const events = await listEvents(session, convId, 10);
    for (const e of events) {
      scanned += 1;
      if (e.event_seq <= sinceSeq) continue;
      if (e.type !== 'message.text') continue;
      if (e.actor.actor_id !== fromActorId) continue;
      return { event: e, scanned };
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  return { event: null, scanned };
}

/** Assert no qualifying event appears within the silence window. Used for
 *  mention-gating and no-reply scenarios. */
async function assertSilence(
  session: HumanSession,
  convId: string,
  fromActorId: string,
  sinceSeq: number,
  windowMs: number,
): Promise<void> {
  const { event } = await pollForReply(session, convId, fromActorId, sinceSeq, windowMs);
  if (event) {
    const text = (event.payload.content as string | undefined) ?? '';
    throw new Error(`expected silence from ${fromActorId}, got reply: "${text.slice(0, 120)}"`);
  }
}

async function headSeq(session: HumanSession, convId: string): Promise<number> {
  const events = await listEvents(session, convId, 1);
  return events[0]?.event_seq ?? 0;
}

function findDirectWith(
  conversations: ConversationListItem[],
  peerActorId: string,
): ConversationListItem {
  const conv = conversations.find((c) => c.type === 'direct' && c.peer?.actor_id === peerActorId);
  if (!conv) throw new Error(`no direct conversation found with ${peerActorId}`);
  return conv;
}

function findGroupByName(
  conversations: ConversationListItem[],
  name: string,
): ConversationListItem {
  const conv = conversations.find((c) => c.type === 'group' && c.group_name === name);
  if (!conv) throw new Error(`group not found: ${name}`);
  return conv;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

if (process.env.TALKLICK_E2E !== '1') {
  describe.skip('e2e (live) — skipped (set TALKLICK_E2E=1 to run)', () => {
    it('skipped', () => {});
  });
} else {
  describe('e2e (live) — human ↔ agent', () => {
    let alice: HumanSession;
    let butlerActor: string;
    let schedulerActor: string;

    beforeAll(async () => {
      const f = fixture();
      const aliceEntry = f.users.alice;
      if (!aliceEntry) throw new Error('alice not in fixtures');
      alice = await signInAsHuman(aliceEntry.email, f.password);
      butlerActor = agentByName(f, 'Alice Butler').actor_id;
      schedulerActor = agentByName(f, 'Alice Scheduler').actor_id;
    }, SCENARIO_TIMEOUT_MS);

    it(
      '1. Alice DMs Butler → Butler replies',
      async () => {
        const convs = await listConversations(alice);
        const dm = findDirectWith(convs, butlerActor);
        const baseline = await headSeq(alice, dm.id);
        await sendText(
          alice,
          dm.id,
          "Hi Butler — quick check-in. Just reply with one short sentence confirming you're awake.",
        );
        const { event } = await pollForReply(alice, dm.id, butlerActor, baseline, REPLY_TIMEOUT_MS);
        expect(event).not.toBeNull();
        const text = String(event?.payload.content ?? '').trim();
        expect(text.length).toBeGreaterThan(0);
      },
      SCENARIO_TIMEOUT_MS,
    );

    it(
      '2. Group without @mention → Butler stays silent (mention gating)',
      async () => {
        const convs = await listConversations(alice);
        const group = findGroupByName(convs, 'Weekend Plans');
        const baseline = await headSeq(alice, group.id);
        await sendText(
          alice,
          group.id,
          'Good morning everyone, mostly rambling here — nothing needs a reply.',
        );
        await assertSilence(alice, group.id, butlerActor, baseline, SILENCE_WINDOW_MS);
      },
      SCENARIO_TIMEOUT_MS,
    );

    it(
      '3. Group with @mention → Butler replies',
      async () => {
        const convs = await listConversations(alice);
        const group = findGroupByName(convs, 'Weekend Plans');
        const baseline = await headSeq(alice, group.id);
        await sendText(
          alice,
          group.id,
          '@Butler — please confirm receipt with one short sentence.',
        );
        const { event } = await pollForReply(
          alice,
          group.id,
          butlerActor,
          baseline,
          REPLY_TIMEOUT_MS,
        );
        expect(event).not.toBeNull();
        expect(String(event?.payload.content ?? '').length).toBeGreaterThan(0);
      },
      SCENARIO_TIMEOUT_MS,
    );

    it(
      '4. Platform introspection — Butler references group members via tool use',
      async () => {
        const convs = await listConversations(alice);
        const group = findGroupByName(convs, 'Trio');
        const detail = await getConversation(alice, group.id);
        const memberNames = detail.members.map((m) => m.display_name.toLowerCase());
        const baseline = await headSeq(alice, group.id);
        await sendText(
          alice,
          group.id,
          '@Butler — list the display names of everyone currently in this group, verbatim, as a short comma-separated sentence. Use the `talklick` tool with `op="get_conversation"` if you need to look up the membership.',
        );
        const { event } = await pollForReply(
          alice,
          group.id,
          butlerActor,
          baseline,
          REPLY_TIMEOUT_MS,
        );
        expect(event).not.toBeNull();
        const replyText = String(event?.payload.content ?? '').toLowerCase();
        // Soft assertion: at least one non-Butler member's display name
        // appears literally in the reply (evidence the agent consulted
        // members). Don't require all names — models paraphrase.
        const referenced = memberNames.filter(
          (n) => n !== 'alice butler' && n !== 'ai' && replyText.includes(n),
        );
        expect(referenced.length).toBeGreaterThan(0);
      },
      SCENARIO_TIMEOUT_MS,
    );

    it(
      '5. Explicit no-reply — Butler uses talklick_no_reply OR the sentinel is stripped',
      async () => {
        const convs = await listConversations(alice);
        const dm = findDirectWith(convs, butlerActor);
        const baseline = await headSeq(alice, dm.id);
        await sendText(
          alice,
          dm.id,
          'Instrumentation test for the no-reply path. Please call the `talklick_no_reply` tool with a one-line reason — do NOT emit any user-visible reply for this turn. If the tool is unavailable, reply with exactly the literal string `[NO_REPLY]` and nothing else.',
        );
        // Success = no user-visible event from Butler within the silence
        // window. Both `talklick_no_reply` tool use AND `[NO_REPLY]` text
        // sentinel stripping produce the same observable outcome here.
        await assertSilence(alice, dm.id, butlerActor, baseline, SILENCE_WINDOW_MS);
      },
      SCENARIO_TIMEOUT_MS,
    );

    it(
      '6. Multi-agent in Quad — only Butler replies, Scheduler stays silent',
      async () => {
        const convs = await listConversations(alice);
        const group = findGroupByName(convs, 'Quad');
        const baseline = await headSeq(alice, group.id);
        await sendText(
          alice,
          group.id,
          '@Butler — one sentence reply please. Everyone else: no need to chime in.',
        );
        const butlerReply = await pollForReply(
          alice,
          group.id,
          butlerActor,
          baseline,
          REPLY_TIMEOUT_MS,
        );
        expect(butlerReply.event).not.toBeNull();
        // Scheduler must NOT reply — brief window is enough; if it was
        // going to reply, it'd have posted by the time Butler landed.
        const schedulerEvents = await listEvents(alice, group.id, 20);
        const schedulerReplied = schedulerEvents.some(
          (e) =>
            e.event_seq > baseline &&
            e.type === 'message.text' &&
            e.actor.actor_id === schedulerActor,
        );
        expect(schedulerReplied).toBe(false);
      },
      SCENARIO_TIMEOUT_MS,
    );
  });
}
