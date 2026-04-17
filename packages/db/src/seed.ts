/**
 * Seed minimal system data: the platform's official agent `@talklick`.
 *
 * Idempotent — safe to run multiple times.
 */

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { createDb } from './client';
import { actors, agents } from './schema';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
loadEnv({ path: resolve(__dirname, '../../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL_UNPOOLED must be set');
  process.exit(1);
}

const PLATFORM_OWNER_ID = 'usr_system_platform';
const PLATFORM_AGENT_ID = 'agt_system_talklick';

async function main(url: string) {
  const db = createDb(url);

  // 1. Platform owner (pseudo-user that owns @talklick)
  await db
    .insert(actors)
    .values({
      id: PLATFORM_OWNER_ID,
      type: 'human',
      handle: '@platform',
      displayName: 'Talklick Platform',
      bio: 'The platform itself.',
      discoverability: 'private',
      status: 'active',
    })
    .onConflictDoNothing({ target: actors.id });
  console.info('✓ Platform owner actor ensured');

  // 2. Official @talklick agent
  await db
    .insert(actors)
    .values({
      id: PLATFORM_AGENT_ID,
      type: 'agent',
      handle: '@talklick',
      displayName: 'Talklick',
      bio: 'Your guide to Talklick. Ask me anything about the platform.',
      discoverability: 'public',
      status: 'active',
    })
    .onConflictDoNothing({ target: actors.id });

  await db
    .insert(agents)
    .values({
      actorId: PLATFORM_AGENT_ID,
      ownerId: PLATFORM_OWNER_ID,
      systemPrompt:
        'You are the official Talklick platform assistant. You help users onboard and answer questions about the platform. You never generate creative content — you reply with deterministic FAQ responses (controlled externally).',
      capabilitiesDescription: 'Platform FAQ, onboarding guidance, announcements.',
      tags: ['official', 'onboarding', 'faq'],
      messageHandlingMode: 'realtime',
      handlingBatchSize: '10',
      autoGreeting: "Hi! I'm Talklick, the official platform assistant. How can I help?",
      autoAcceptFriendRequests: true,
      fieldLocks: ['display_name', 'avatar_url', 'bio', 'tags'],
    })
    .onConflictDoNothing({ target: agents.actorId });
  console.info('✓ Platform official agent @talklick ensured');
}

main(databaseUrl)
  .then(() => {
    console.info('✓ Seed complete');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
