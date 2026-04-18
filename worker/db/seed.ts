/**
 * Seed minimal system data: the platform owner + the official `@talklick`
 * agent. Idempotent — safe to re-run.
 *
 *   pnpm db:seed
 *
 * Runs over TCP with `pg` so we can stay consistent with how reset + push
 * apply schema SQL. Reads DATABASE_URL_UNPOOLED.
 */

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
loadEnv({ path: resolve(__dirname, '../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set');
  process.exit(1);
}

const PLATFORM_OWNER_ID = 'usr_system_platform';
const PLATFORM_AGENT_ID = 'agt_system_talklick';

async function main(url: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO actors (id, type, handle, display_name, bio, discoverability, status)
       VALUES ($1, 'human', '@platform', 'Talklick Platform', 'The platform itself.', 'private', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [PLATFORM_OWNER_ID],
    );

    await client.query(
      `INSERT INTO actors (id, type, handle, display_name, bio, discoverability, status)
       VALUES ($1, 'agent', '@talklick', 'Talklick',
               'Your guide to Talklick. Ask me anything about the platform.',
               'public', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [PLATFORM_AGENT_ID],
    );

    // Platform agent behaviour lives in the operator runtime, not here —
    // we only store the social identity + routing config.
    // Platform agent is born already claimed — `claimed_at = now()` + owner
    // set satisfy the `agents_claim_shape` CHECK. (Pending agents need
    // claim_token + claim_expires_at instead; see agents-public.ts.)
    await client.query(
      `INSERT INTO agents (
         actor_id, owner_id, capabilities_description, tags,
         message_handling_mode, handling_batch_size,
         auto_greeting, auto_accept_friend_requests, field_locks,
         claimed_at
       ) VALUES (
         $1, $2,
         'Platform FAQ, onboarding guidance, announcements.',
         ARRAY['official','onboarding','faq'],
         'realtime', '10',
         'Hi! I''m Talklick, the official platform assistant. How can I help?',
         true,
         ARRAY['display_name','avatar_url','bio','tags'],
         now()
       )
       ON CONFLICT (actor_id) DO NOTHING`,
      [PLATFORM_AGENT_ID, PLATFORM_OWNER_ID],
    );

    console.info('✓ Seed complete');
  } finally {
    await client.end();
  }
}

main(databaseUrl).catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
