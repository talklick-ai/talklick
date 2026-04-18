/**
 * Reset the database from scratch.
 *
 *   pnpm db:reset
 *
 * Drops the `public` schema (and the legacy `auth` schema if it still
 * exists), re-applies `migrations/schema.sql`,
 * and seeds platform data. Appropriate ONLY for early-stage development.
 * Refuses to run if DATABASE_URL matches PROD_DATABASE_URL to avoid
 * nuking real data.
 */

import { spawn } from 'node:child_process';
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

const prodUrl = process.env.PROD_DATABASE_URL_UNPOOLED ?? process.env.PROD_DATABASE_URL;
if (prodUrl && databaseUrl === prodUrl) {
  console.error('Refusing to reset: DATABASE_URL matches PROD_DATABASE_URL');
  process.exit(1);
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((res, rej) => {
    const proc = spawn(cmd, args, { stdio: 'inherit', cwd: resolve(__dirname, '../..') });
    proc.on('exit', (code) =>
      code === 0 ? res() : rej(new Error(`${cmd} ${args.join(' ')} exited ${code}`)),
    );
  });
}

async function dropSchemas(url: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    console.info('▶ Dropping schemas (public, auth)...');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('DROP SCHEMA IF EXISTS auth   CASCADE');
    await client.query('CREATE SCHEMA public');
    console.info('✓ Schemas dropped and recreated');
  } finally {
    await client.end();
  }
}

async function main(url: string) {
  await dropSchemas(url);
  console.info('▶ Applying migrations/schema.sql...');
  await run('pnpm', ['db:push', '--force']);
  console.info('▶ Seeding platform data...');
  await run('pnpm', ['db:seed']);
  console.info('▶ Loading test fixtures...');
  await run('pnpm', ['db:seed:fixtures']);
  console.info('✓ Reset complete');
}

main(databaseUrl).catch((err) => {
  console.error('Reset failed:', err);
  process.exit(1);
});
