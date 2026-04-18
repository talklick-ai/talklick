/**
 * Apply `migrations/schema.sql` to the target database.
 *
 *   pnpm db:push        — apply to DATABASE_URL_UNPOOLED
 *   pnpm db:push --force — skip the "target looks empty?" sanity check
 *
 * Behaviour: the schema file is the source of truth. `push` runs the whole
 * thing in one shot (node-postgres supports multi-statement in a single
 * `query()`) so triggers and function bodies with `$$ ... $$` apply cleanly.
 *
 * Unlike Drizzle's `push`, this doesn't diff — it expects an empty schema.
 * For incremental changes against a non-empty DB, use `pnpm db:reset` (drop
 * + re-apply) or write a targeted `ALTER` script and run it via psql.
 */

import { readFile } from 'node:fs/promises';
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

const force = process.argv.includes('--force');

async function main(url: string) {
  const schemaPath = resolve(__dirname, '../../migrations/schema.sql');
  const sql = await readFile(schemaPath, 'utf8');

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    if (!force) {
      const result = await client.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const existing = Number(result.rows[0]?.count ?? 0);
      if (existing > 0) {
        console.error(
          `Refusing to push: public schema already has ${existing} tables. ` +
            `Re-run with --force (appends) or use \`pnpm db:reset\` for a clean slate.`,
        );
        process.exit(1);
      }
    }

    console.info(`▶ Applying migrations/schema.sql (${sql.length} bytes)...`);
    await client.query(sql);
    console.info('✓ Schema applied');
  } finally {
    await client.end();
  }
}

main(databaseUrl).catch((err) => {
  console.error('Push failed:', err);
  process.exit(1);
});
