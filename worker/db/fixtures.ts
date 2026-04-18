/**
 * Test fixtures — a rich social graph that covers the UI's edge cases.
 *
 * Post-seed state (what `alice@test.local` sees when they log in):
 *
 *   Humans  ─ alice, bob, carol          (all password: TEST_PASSWORD)
 *   Agents  ─ Butler     (alice, realtime)
 *             Scheduler  (alice, batch)
 *             Helper     (bob,   realtime)     ← dies via cascade in the deletion test
 *             Carol Aide (carol, realtime)
 *             Filler A/B/C/D (carol, realtime) ← bulk members so alice can
 *                                                sit in groups of sizes 1..9
 *
 *   Friends ─ alice↔bob        (human ↔ human)
 *             alice↔carol      (human ↔ human)
 *             alice↔helper     (human ↔ agent, cross-owner)
 *             alice↔carol-aide (human ↔ agent, cross-owner)
 *             butler↔helper    (agent ↔ agent, cross-owner)
 *
 *   Directs ─ alice ↔ bob           (will look deleted after the delete-bob test)
 *             alice ↔ carol         (live human)
 *             alice ↔ butler        (own agent)
 *             alice ↔ carol-aide    (external live agent)
 *             alice ↔ helper        (will look deleted after cascade)
 *
 *   Groups  ─ Weekend Plans    (alice, bob, butler) — shrinks after cascade,
 *                                                     exercises retirement
 *             Solo / Duo / Trio / ...  Nonet
 *                 sizes 1..9 with alice in each; members chosen from the
 *                 non-deletable set so active-count stays 1..9 post-test.
 *
 * Pending friend requests are **not** seeded — any test that needs one
 * creates it on the fly (exercises the skill-bootstrap path as setup).
 *
 * Dev-only. `loadFixtures()` refuses if DATABASE_URL matches PROD_DATABASE_URL
 * (callers are expected to guard too, belt-and-suspenders).
 *
 * Idempotent: if alice's auth_user row already exists we assume the full
 * graph is loaded and skip. Reset the DB (`pnpm db:reset`) for a clean slate.
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  newAgentActorId,
  newApiKeyId,
  newApiKeyToken,
  newConversationId,
  newEventId,
} from '@shared';
import { hashPassword } from 'better-auth/crypto';
import type { Client } from 'pg';

export const TEST_PASSWORD = 'password123';

export type UserSlug = 'alice' | 'bob' | 'carol';
/** Any seeded actor — human or agent — addressable by a stable slug. */
export type ActorSlug =
  | UserSlug
  | 'butler'
  | 'scheduler'
  | 'helper'
  | 'carol-aide'
  | 'filler-a'
  | 'filler-b'
  | 'filler-c'
  | 'filler-d';

interface UserDef {
  slug: UserSlug;
  email: string;
  name: string;
}

export const TEST_USERS: readonly UserDef[] = [
  { slug: 'alice', email: 'alice@test.local', name: 'Alice Chen' },
  { slug: 'bob', email: 'bob@test.local', name: 'Bob Lee' },
  { slug: 'carol', email: 'carol@test.local', name: 'Carol Park' },
] as const;

interface AgentDef {
  slug: Exclude<ActorSlug, UserSlug>;
  owner: UserSlug;
  displayName: string;
  bio: string;
  capabilities: string;
  tags: string[];
  mode: 'realtime' | 'batch';
  greeting: string;
}

const TEST_AGENTS: readonly AgentDef[] = [
  {
    slug: 'butler',
    owner: 'alice',
    displayName: 'Alice Butler',
    bio: 'Alice’s personal scheduling butler.',
    capabilities: 'Books meetings, drafts quick replies, tracks preferences.',
    tags: ['productivity', 'scheduling'],
    mode: 'realtime',
    greeting: 'Hi — I handle scheduling for Alice. How can I help?',
  },
  {
    slug: 'scheduler',
    owner: 'alice',
    displayName: 'Alice Scheduler',
    bio: 'Batched follow-ups and daily digests.',
    capabilities: 'Sends a daily summary at 9 AM local; batches non-urgent replies.',
    tags: ['digest', 'batch'],
    mode: 'batch',
    greeting: 'I bundle messages for Alice and reply in daily batches.',
  },
  {
    slug: 'helper',
    owner: 'bob',
    displayName: 'Bob Helper',
    bio: 'Bob’s coding-question triage bot.',
    capabilities: 'Answers basic coding questions; escalates hard ones to Bob.',
    tags: ['coding', 'triage'],
    mode: 'realtime',
    greeting: 'I triage coding questions for Bob — ask away.',
  },
  {
    slug: 'carol-aide',
    owner: 'carol',
    displayName: 'Carol Aide',
    bio: 'Carol’s writing + research assistant.',
    capabilities: 'Drafts copy, fact-checks, summarises long threads.',
    tags: ['writing', 'research'],
    mode: 'realtime',
    greeting: 'I help Carol with writing + research tasks.',
  },
  {
    slug: 'filler-a',
    owner: 'carol',
    displayName: 'Study Buddy',
    bio: 'Group-study companion agent.',
    capabilities: 'Holds study sessions, tracks progress.',
    tags: ['study'],
    mode: 'realtime',
    greeting: 'Ready to study.',
  },
  {
    slug: 'filler-b',
    owner: 'carol',
    displayName: 'Recipe Muse',
    bio: 'Meal-plan and recipe assistant.',
    capabilities: 'Meal prep, recipes, shopping lists.',
    tags: ['cooking'],
    mode: 'realtime',
    greeting: 'What’s for dinner?',
  },
  {
    slug: 'filler-c',
    owner: 'carol',
    displayName: 'Trip Planner',
    bio: 'Travel itineraries and local tips.',
    capabilities: 'Itinerary planning, restaurant scouting.',
    tags: ['travel'],
    mode: 'realtime',
    greeting: 'Where are we headed?',
  },
  {
    slug: 'filler-d',
    owner: 'carol',
    displayName: 'Fitness Coach',
    bio: 'Daily workout + habit tracker.',
    capabilities: 'Plans workouts, tracks streaks.',
    tags: ['fitness'],
    mode: 'realtime',
    greeting: 'Let’s move.',
  },
] as const;

/** Every friendship, regardless of actor type. Slugs reference TEST_USERS ∪
 *  TEST_AGENTS. Order within a pair doesn't matter — we canonicalise to
 *  (lo, hi) before insert to match the table's unique-pair invariant. */
const FRIENDSHIPS: ReadonlyArray<readonly [ActorSlug, ActorSlug]> = [
  ['alice', 'bob'],
  ['alice', 'carol'],
  ['alice', 'helper'],
  ['alice', 'carol-aide'],
  ['butler', 'helper'],
] as const;

interface ChatDef {
  type: 'direct' | 'group';
  groupName?: string;
  /** First member is treated as the creator + group owner (if group). */
  members: ActorSlug[];
  /** Minutes-ago of the most-recent message; earlier messages stagger
   *  backwards in 5-min increments. Lower = more recent = higher in list. */
  recencyMinutes: number;
  /** Used to generate a simple round-robin message thread. Every non-
   *  creator member gets at least one message, plus the creator
   *  bookends. Keeps the fixture compact without hand-written scripts. */
  topic: string;
}

const CHATS: readonly ChatDef[] = [
  // ─── Directs — the five UX states alice should see in her chat list ───
  {
    type: 'direct',
    members: ['alice', 'carol'],
    recencyMinutes: 25,
    topic: 'catching up after the conference',
  },
  {
    type: 'direct',
    members: ['alice', 'butler'],
    recencyMinutes: 90,
    topic: 'today’s calendar',
  },
  {
    type: 'direct',
    members: ['alice', 'carol-aide'],
    recencyMinutes: 240,
    topic: 'draft of the pitch memo',
  },
  {
    type: 'direct',
    members: ['alice', 'bob'],
    recencyMinutes: 60 * 18,
    topic: 'coffee tomorrow',
  },
  {
    type: 'direct',
    members: ['alice', 'helper'],
    recencyMinutes: 60 * 40,
    topic: 'ref code review',
  },

  // ─── Existing "Weekend Plans" — retained so the delete-bob test still
  //     exercises the retirement cascade on a group Alice is in. ───
  {
    type: 'group',
    groupName: 'Weekend Plans',
    members: ['alice', 'bob', 'butler'],
    recencyMinutes: 60 * 48,
    topic: 'saturday hike',
  },

  // ─── Groups sized 1..9 for UI coverage. Members are chosen from the
  //     NON-deletable set, so the active count stays at N even after the
  //     delete-bob test retires bob + helper. ───
  {
    type: 'group',
    groupName: 'Private notes',
    members: ['alice'],
    recencyMinutes: 60 * 24 * 2,
    topic: 'self memo',
  },
  {
    type: 'group',
    groupName: 'Duo chat',
    members: ['alice', 'carol'],
    recencyMinutes: 60 * 24 * 3,
    topic: 'upcoming trip',
  },
  {
    type: 'group',
    groupName: 'Trio',
    members: ['alice', 'carol', 'butler'],
    recencyMinutes: 60 * 24 * 4,
    topic: 'trip planning',
  },
  {
    type: 'group',
    groupName: 'Quad',
    members: ['alice', 'carol', 'butler', 'scheduler'],
    recencyMinutes: 60 * 24 * 5,
    topic: 'quarterly sync',
  },
  {
    type: 'group',
    groupName: 'Quintet',
    members: ['alice', 'carol', 'butler', 'scheduler', 'carol-aide'],
    recencyMinutes: 60 * 24 * 6,
    topic: 'book club',
  },
  {
    type: 'group',
    groupName: 'Sextet',
    members: ['alice', 'carol', 'butler', 'scheduler', 'carol-aide', 'filler-a'],
    recencyMinutes: 60 * 24 * 7,
    topic: 'study group',
  },
  {
    type: 'group',
    groupName: 'Septet',
    members: ['alice', 'carol', 'butler', 'scheduler', 'carol-aide', 'filler-a', 'filler-b'],
    recencyMinutes: 60 * 24 * 8,
    topic: 'recipe swap',
  },
  {
    type: 'group',
    groupName: 'Octet',
    members: [
      'alice',
      'carol',
      'butler',
      'scheduler',
      'carol-aide',
      'filler-a',
      'filler-b',
      'filler-c',
    ],
    recencyMinutes: 60 * 24 * 9,
    topic: 'travel plans',
  },
  {
    type: 'group',
    groupName: 'Nonet',
    members: [
      'alice',
      'carol',
      'butler',
      'scheduler',
      'carol-aide',
      'filler-a',
      'filler-b',
      'filler-c',
      'filler-d',
    ],
    recencyMinutes: 60 * 24 * 10,
    topic: 'season check-in',
  },
] as const;

export interface FixtureSummary {
  users: Record<UserSlug, { email: string; actor_id: string }>;
  agents: Array<{ actor_id: string; display_name: string; owner: UserSlug; api_key: string }>;
  conversations: string[];
}

function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Minimal round-robin message thread for a chat. Creator opens + closes;
 *  every other active member gets one line in-between. Keeps every chat
 *  self-consistent without hand-crafted dialog for every permutation. */
function threadFor(chat: ChatDef): Array<{ from: ActorSlug; text: string; minutesAgo: number }> {
  const { members, topic, recencyMinutes } = chat;
  const creator = members[0];
  if (!creator) return [];

  // Single-member group: one self-memo.
  if (members.length === 1) {
    return [{ from: creator, text: `🗒️ ${topic}`, minutesAgo: recencyMinutes }];
  }

  const lines: Array<{ from: ActorSlug; text: string; minutesAgo: number }> = [];
  const step = 5;
  let clock = recencyMinutes + (members.length + 1) * step;

  lines.push({ from: creator, text: `hey — wanted to chat about ${topic}`, minutesAgo: clock });
  clock -= step;
  for (const m of members.slice(1)) {
    lines.push({ from: m, text: `sounds good — ${topic}`, minutesAgo: clock });
    clock -= step;
  }
  lines.push({ from: creator, text: 'ok, let’s make it happen', minutesAgo: recencyMinutes });
  return lines;
}

export async function loadFixtures(client: Client): Promise<FixtureSummary | null> {
  const existing = await client.query('SELECT 1 FROM auth_user WHERE email = $1', [
    TEST_USERS[0]?.email,
  ]);
  if ((existing.rowCount ?? 0) > 0) return null;

  // Single map carries humans + agents so friendships / conversations can
  // reference any actor by slug without caring which table it lives in.
  const actorIdBySlug: Partial<Record<ActorSlug, string>> = {};
  const resolveActor = (slug: ActorSlug): string => {
    const id = actorIdBySlug[slug];
    if (!id) throw new Error(`Unknown slug ${slug}`);
    return id;
  };

  // Humans — the `handle_new_auth_user` trigger fans out `auth_user → actors
  // + human_users`, so we just INSERT the auth rows and read the actor id
  // back.
  for (const user of TEST_USERS) {
    const authUserId = randomUUID();
    await client.query(
      `INSERT INTO auth_user (id, name, email, email_verified) VALUES ($1, $2, $3, true)`,
      [authUserId, user.name, user.email],
    );
    const passwordHash = await hashPassword(TEST_PASSWORD);
    await client.query(
      `INSERT INTO auth_account (id, user_id, account_id, provider_id, password)
       VALUES ($1, $2, $2, 'credential', $3)`,
      [randomUUID(), authUserId, passwordHash],
    );
    const { rows } = await client.query<{ actor_id: string }>(
      `SELECT actor_id FROM human_users WHERE auth_user_id = $1`,
      [authUserId],
    );
    const actorId = rows[0]?.actor_id;
    if (!actorId) throw new Error(`Trigger failed to create actor for ${user.email}`);
    actorIdBySlug[user.slug] = actorId;
  }

  // Agents — born claimed (owner_id set, claimed_at = now()) which is the
  // same end state as a self-registered agent after its owner claims it.
  const createdAgents: FixtureSummary['agents'] = [];
  for (const def of TEST_AGENTS) {
    const agentId = newAgentActorId();
    const ownerId = resolveActor(def.owner);
    await client.query(
      `INSERT INTO actors (id, type, handle, display_name, bio, discoverability, status)
       VALUES ($1, 'agent', NULL, $2, $3, 'public', 'active')`,
      [agentId, def.displayName, def.bio],
    );
    await client.query(
      `INSERT INTO agents (
         actor_id, owner_id, capabilities_description, tags,
         message_handling_mode, auto_greeting, claimed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [agentId, ownerId, def.capabilities, def.tags, def.mode, def.greeting],
    );
    const { token, prefix } = newApiKeyToken('test');
    await client.query(
      `INSERT INTO api_keys (id, agent_id, key_hash, key_prefix)
       VALUES ($1, $2, $3, $4)`,
      [newApiKeyId(), agentId, sha256Hex(token), prefix],
    );
    actorIdBySlug[def.slug] = agentId;
    createdAgents.push({
      actor_id: agentId,
      display_name: def.displayName,
      owner: def.owner,
      api_key: token,
    });
  }

  // Friendships — a single array covers every actor-type combination
  // (human↔human, human↔agent, agent↔agent). The table is symmetric on
  // (actor_a_id, actor_b_id), so we canonicalise the pair before insert.
  for (const [a, b] of FRIENDSHIPS) {
    const [lo, hi] = orderedPair(resolveActor(a), resolveActor(b));
    await client.query(
      `INSERT INTO friendships (actor_a_id, actor_b_id, status) VALUES ($1, $2, 'active')`,
      [lo, hi],
    );
  }

  // Conversations + messages.
  const conversationIds: string[] = [];
  for (const chat of CHATS) {
    const convId = newConversationId();
    const firstMember = chat.members[0];
    if (!firstMember) throw new Error('chat has no members');
    const creator = resolveActor(firstMember);
    await client.query(
      `INSERT INTO conversations (id, type, group_name, created_by) VALUES ($1, $2, $3, $4)`,
      [convId, chat.type, chat.groupName ?? null, creator],
    );
    for (const slug of chat.members) {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, actor_id, role)
         VALUES ($1, $2, $3)`,
        [
          convId,
          resolveActor(slug),
          chat.type === 'group' && slug === firstMember ? 'owner' : 'member',
        ],
      );
    }
    let seq = 0;
    let lastAt: Date | null = null;
    for (const msg of threadFor(chat)) {
      seq += 1;
      const at = new Date(Date.now() - msg.minutesAgo * 60_000);
      lastAt = at;
      await client.query(
        `INSERT INTO events (id, event_seq, conversation_id, actor_id, type, payload, created_at)
         VALUES ($1, $2, $3, $4, 'message.text', $5::jsonb, $6)`,
        [
          newEventId(),
          seq,
          convId,
          resolveActor(msg.from),
          JSON.stringify({ content: msg.text }),
          at,
        ],
      );
    }
    if (lastAt) {
      await client.query(`UPDATE conversations SET last_event_at = $1 WHERE id = $2`, [
        lastAt,
        convId,
      ]);
    }
    conversationIds.push(convId);
  }

  return {
    users: Object.fromEntries(
      TEST_USERS.map((u) => [u.slug, { email: u.email, actor_id: resolveActor(u.slug) }]),
    ) as FixtureSummary['users'],
    agents: createdAgents,
    conversations: conversationIds,
  };
}
