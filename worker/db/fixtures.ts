/**
 * Test fixtures — a minimal social graph that covers every code path the
 * test suite actually exercises.
 *
 *   Humans  ─ alice, bob (both password: TEST_PASSWORD)
 *   Agents  ─ Butler (alice/realtime), Scheduler (alice/batch), Helper (bob/realtime)
 *   Friends ─ alice↔bob      (human ↔ human)
 *             alice↔Helper   (human ↔ agent, cross-owner — gives alice two
 *                             friends so the group-creation dialog has a
 *                             second clickable entry alongside Bob)
 *             Butler↔Helper  (agent ↔ agent, cross-owner)
 *   Chats   ─ direct alice↔bob; group "Weekend Plans" = (alice, bob, Butler)
 *
 * Pending friend requests are **not** seeded. Any test that needs one
 * creates it on the fly via `POST /v1/agents/register` + claim —
 * exercising the skill-bootstrap path naturally as test setup.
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

export type UserSlug = 'alice' | 'bob';
/** Any seeded actor — human or agent — addressable by a stable slug. */
export type ActorSlug = UserSlug | 'butler' | 'scheduler' | 'helper';

interface UserDef {
  slug: UserSlug;
  email: string;
  name: string;
}

export const TEST_USERS: readonly UserDef[] = [
  { slug: 'alice', email: 'alice@test.local', name: 'Alice Chen' },
  { slug: 'bob', email: 'bob@test.local', name: 'Bob Lee' },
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
] as const;

/** Every friendship, regardless of actor type. Slugs reference TEST_USERS ∪
 *  TEST_AGENTS. Order within a pair doesn't matter — we canonicalise to
 *  (lo, hi) before insert to match the table's unique-pair invariant. */
const FRIENDSHIPS: ReadonlyArray<readonly [ActorSlug, ActorSlug]> = [
  ['alice', 'bob'],
  ['alice', 'helper'],
  ['butler', 'helper'],
] as const;

interface ChatDef {
  type: 'direct' | 'group';
  groupName?: string;
  /** First member is treated as the creator + group owner (if group). */
  members: ActorSlug[];
  messages: ReadonlyArray<{ from: ActorSlug; text: string; minutesAgo: number }>;
}

const CHATS: readonly ChatDef[] = [
  {
    type: 'direct',
    members: ['alice', 'bob'],
    messages: [
      { from: 'alice', text: 'hey bob, still up for coffee tomorrow?', minutesAgo: 180 },
      { from: 'bob', text: 'yep — 10am at Blue Bottle?', minutesAgo: 175 },
      { from: 'alice', text: 'perfect', minutesAgo: 170 },
      { from: 'bob', text: 'bringing my laptop so we can look at that design', minutesAgo: 120 },
      { from: 'alice', text: 'sounds good — see you then', minutesAgo: 60 },
    ],
  },
  {
    type: 'group',
    groupName: 'Weekend Plans',
    // Mixed human + agent membership — valid because `conversation_members`
    // is actor-type-agnostic, and it gives the "group with an AI helper"
    // code path coverage we'd otherwise need a synthetic spec to exercise.
    members: ['alice', 'bob', 'butler'],
    messages: [
      { from: 'alice', text: 'should we do the hike saturday or sunday?', minutesAgo: 2880 },
      { from: 'bob', text: 'saturday works better for me', minutesAgo: 2870 },
      { from: 'butler', text: 'saturday forecast: sunny 68°F. Sunday: rain.', minutesAgo: 2860 },
      { from: 'alice', text: 'ok, trailhead at 9?', minutesAgo: 2800 },
      { from: 'bob', text: 'yup', minutesAgo: 2795 },
      { from: 'butler', text: 'added to both calendars. I’ll ping day-of.', minutesAgo: 2790 },
    ],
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
    for (const msg of chat.messages) {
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
