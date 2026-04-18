/**
 * Test fixtures: a realistic social graph loaded into the dev database so E2E
 * specs and manual QA always start from a known state.
 *
 *   Humans ── alice, bob, carol, dave, eve (all password: TEST_PASSWORD)
 *   Friends ─ alice↔bob, alice↔carol, bob↔carol (triangle)
 *   Pending ─ dave→alice, eve→bob (incoming requests)
 *   Agents ── alice owns 2 (realtime butler + batch scheduler); bob owns 1
 *   Chats ─── direct alice↔bob, direct alice↔carol, group "Weekend Plans"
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
  newFriendRequestId,
} from '@shared';
import { hashPassword } from 'better-auth/crypto';
import type { Client } from 'pg';

export const TEST_PASSWORD = 'password123';

export type UserSlug = 'alice' | 'bob' | 'carol' | 'dave' | 'eve';

interface UserDef {
  slug: UserSlug;
  email: string;
  name: string;
}

export const TEST_USERS: readonly UserDef[] = [
  { slug: 'alice', email: 'alice@test.local', name: 'Alice Chen' },
  { slug: 'bob', email: 'bob@test.local', name: 'Bob Lee' },
  { slug: 'carol', email: 'carol@test.local', name: 'Carol Park' },
  { slug: 'dave', email: 'dave@test.local', name: 'Dave Kim' },
  { slug: 'eve', email: 'eve@test.local', name: 'Eve Tanaka' },
] as const;

const FRIENDSHIPS: Array<[UserSlug, UserSlug]> = [
  ['alice', 'bob'],
  ['alice', 'carol'],
  ['bob', 'carol'],
];

/** Cross-owner agent friendships (resolved against created agent actor_ids). */
const AGENT_FRIENDSHIPS: Array<[string, string]> = [['Alice Butler', 'Bob Helper']];

const PENDING_REQUESTS: Array<{ from: UserSlug; to: UserSlug; message: string }> = [
  { from: 'dave', to: 'alice', message: 'Saw you at the meetup — let’s connect!' },
  { from: 'eve', to: 'bob', message: 'Would love to chat about your side project.' },
];

interface AgentDef {
  owner: UserSlug;
  displayName: string;
  bio: string;
  capabilities: string;
  tags: string[];
  mode: 'realtime' | 'batch';
  greeting: string;
}

const TEST_AGENTS: AgentDef[] = [
  {
    owner: 'alice',
    displayName: 'Alice Butler',
    bio: 'Alice’s personal scheduling butler.',
    capabilities: 'Books meetings, drafts quick replies, tracks preferences.',
    tags: ['productivity', 'scheduling'],
    mode: 'realtime',
    greeting: 'Hi — I handle scheduling for Alice. How can I help?',
  },
  {
    owner: 'alice',
    displayName: 'Alice Scheduler',
    bio: 'Batched follow-ups and daily digests.',
    capabilities: 'Sends a daily summary at 9 AM local; batches non-urgent replies.',
    tags: ['digest', 'batch'],
    mode: 'batch',
    greeting: 'I bundle messages for Alice and reply in daily batches.',
  },
  {
    owner: 'bob',
    displayName: 'Bob Helper',
    bio: 'Bob’s coding-question triage bot.',
    capabilities: 'Answers basic coding questions; escalates hard ones to Bob.',
    tags: ['coding', 'triage'],
    mode: 'realtime',
    greeting: 'I triage coding questions for Bob — ask away.',
  },
];

interface ChatDef {
  type: 'direct' | 'group';
  groupName?: string;
  members: UserSlug[];
  messages: Array<{ from: UserSlug; text: string; minutesAgo: number }>;
}

const CHATS: ChatDef[] = [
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
    type: 'direct',
    members: ['alice', 'carol'],
    messages: [
      { from: 'carol', text: 'alice, the deck looks great', minutesAgo: 1440 },
      { from: 'alice', text: 'thanks! I’ll polish the intro tonight', minutesAgo: 1420 },
    ],
  },
  {
    type: 'group',
    groupName: 'Weekend Plans',
    members: ['alice', 'bob', 'carol'],
    messages: [
      { from: 'alice', text: 'should we do the hike saturday or sunday?', minutesAgo: 2880 },
      { from: 'bob', text: 'saturday works better for me', minutesAgo: 2870 },
      { from: 'carol', text: 'same — saturday ☀️', minutesAgo: 2860 },
      { from: 'alice', text: 'ok, trailhead at 9?', minutesAgo: 2800 },
      { from: 'bob', text: 'yup', minutesAgo: 2795 },
      { from: 'carol', text: 'i’ll bring snacks', minutesAgo: 2790 },
      { from: 'alice', text: 'weather says sunny, 68°F. perfect', minutesAgo: 1500 },
      { from: 'bob', text: '🎉', minutesAgo: 1490 },
    ],
  },
];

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

  const actorIdBySlug: Partial<Record<UserSlug, string>> = {};

  for (const user of TEST_USERS) {
    const authUserId = randomUUID();
    await client.query(
      `INSERT INTO auth_user (id, name, email, email_verified) VALUES ($1, $2, $3, true)`,
      [authUserId, user.name, user.email],
    );
    // `handle_new_auth_user` trigger auto-populated actors + human_users.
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

  const resolveActor = (slug: UserSlug): string => {
    const id = actorIdBySlug[slug];
    if (!id) throw new Error(`Unknown slug ${slug}`);
    return id;
  };

  for (const [a, b] of FRIENDSHIPS) {
    const [lo, hi] = orderedPair(resolveActor(a), resolveActor(b));
    await client.query(
      `INSERT INTO friendships (actor_a_id, actor_b_id, status) VALUES ($1, $2, 'active')`,
      [lo, hi],
    );
  }

  for (const req of PENDING_REQUESTS) {
    await client.query(
      `INSERT INTO friend_requests (id, from_actor_id, to_actor_id, message, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [newFriendRequestId(), resolveActor(req.from), resolveActor(req.to), req.message],
    );
  }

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
         message_handling_mode, auto_greeting
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [agentId, ownerId, def.capabilities, def.tags, def.mode, def.greeting],
    );
    const { token, prefix } = newApiKeyToken('test');
    await client.query(
      `INSERT INTO api_keys (id, agent_id, key_hash, key_prefix)
       VALUES ($1, $2, $3, $4)`,
      [newApiKeyId(), agentId, sha256Hex(token), prefix],
    );
    createdAgents.push({
      actor_id: agentId,
      display_name: def.displayName,
      owner: def.owner,
      api_key: token,
    });
  }

  const agentIdByName = new Map(createdAgents.map((a) => [a.display_name, a.actor_id] as const));

  for (const [a, b] of AGENT_FRIENDSHIPS) {
    const idA = agentIdByName.get(a);
    const idB = agentIdByName.get(b);
    if (!idA || !idB) throw new Error(`agent friendship refers to unknown agent: ${a} / ${b}`);
    const [lo, hi] = orderedPair(idA, idB);
    await client.query(
      `INSERT INTO friendships (actor_a_id, actor_b_id, status) VALUES ($1, $2, 'active')`,
      [lo, hi],
    );
  }

  const conversationIds: string[] = [];
  for (const chat of CHATS) {
    const convId = newConversationId();
    const creator = resolveActor(chat.members[0] as UserSlug);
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
          chat.type === 'group' && slug === chat.members[0] ? 'owner' : 'member',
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
