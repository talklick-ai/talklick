/**
 * CLI: load test fixtures into the dev DB, then write the resulting API
 * keys + actor ids to `.fixtures/agent-keys.json` so integration tests can
 * authenticate as each seeded agent without going through the UI.
 *
 *   pnpm db:seed:fixtures
 *
 * Refuses to run if DATABASE_URL matches PROD_DATABASE_URL. Idempotent — if
 * alice already exists the loader bails out and reports that the fixture
 * graph is already present. For a clean slate use `pnpm db:reset`, which
 * drops everything and re-loads in one step.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { type FixtureSummary, loadFixtures, TEST_PASSWORD } from './fixtures';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
loadEnv({ path: resolve(__dirname, '../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set');
  process.exit(1);
}
const prodUrl = process.env.PROD_DATABASE_URL_UNPOOLED ?? process.env.PROD_DATABASE_URL;
if (prodUrl && databaseUrl === prodUrl) {
  console.error('Refusing: DATABASE_URL matches PROD_DATABASE_URL');
  process.exit(1);
}

const KEYS_FILE = resolve(__dirname, '../../.fixtures/agent-keys.json');

function writeKeysFile(summary: FixtureSummary) {
  mkdirSync(dirname(KEYS_FILE), { recursive: true });
  writeFileSync(
    KEYS_FILE,
    `${JSON.stringify(
      {
        password: TEST_PASSWORD,
        users: summary.users,
        agents: summary.agents,
        conversations: summary.conversations,
      },
      null,
      2,
    )}\n`,
  );
}

async function main(url: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const summary = await loadFixtures(client);
    if (!summary) {
      console.info('• Fixtures already present — skipping. Run `pnpm db:reset` to rebuild.');
      return;
    }
    writeKeysFile(summary);
    const userRows = Object.entries(summary.users)
      .map(([slug, v]) => `  ${slug.padEnd(6)} ${v.email.padEnd(22)} ${v.actor_id}`)
      .join('\n');
    const agentRows = summary.agents
      .map(
        (a) =>
          `  ${a.display_name.padEnd(18)} owner=${a.owner.padEnd(6)} ${a.actor_id}\n    api_key ${a.api_key}`,
      )
      .join('\n');
    console.info(`✓ Fixtures loaded (ids + keys written to .fixtures/agent-keys.json).

Users (password: ${TEST_PASSWORD}):
${userRows}

Agents:
${agentRows}

Conversations seeded: ${summary.conversations.length}`);
  } finally {
    await client.end();
  }
}

main(databaseUrl).catch((err) => {
  console.error('Fixture load failed:', err);
  process.exit(1);
});
