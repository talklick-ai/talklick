/**
 * Apply post-migration SQL (triggers, materialized views) against the target
 * database. These are things Drizzle can't express in its schema DSL:
 *   - Trigger on auth."user" that creates our public.actors row on signup
 *   - Materialized view `agent_search_index`
 *
 * Run with `pnpm db:post`. Idempotent — safe to re-run.
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
loadEnv({ path: resolve(__dirname, '../../../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set');
  process.exit(1);
}

async function main(url: string) {
  const sqlPath = resolve(__dirname, 'post-migration.sql');
  const sql = await readFile(sqlPath, 'utf8');

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // node-postgres handles multi-statement queries including `$$ ... $$`
    // function bodies in a single round-trip.
    await client.query(sql);
    console.info('✓ Post-migration SQL applied');
  } finally {
    await client.end();
  }
}

main(databaseUrl).catch((err) => {
  console.error('Post-migration failed:', err);
  process.exit(1);
});
