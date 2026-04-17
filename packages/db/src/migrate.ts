/**
 * Apply generated migrations to the target database.
 *
 * Usage:
 *   pnpm --filter @talklick/db migrate
 *
 * The target DB is chosen by env:
 *   DATABASE_URL_UNPOOLED (preferred, required for migrations — direct conn)
 *   DATABASE_URL (fallback, pooled connections may not support DDL cleanly)
 */

import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { config as loadEnv } from 'dotenv';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

loadEnv({ path: resolve(__dirname, '../../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL_UNPOOLED must be set');
  process.exit(1);
}

async function main() {
  const sql = neon(databaseUrl!);
  const db = drizzle(sql);

  console.info('▶ Running Drizzle migrations...');
  await migrate(db, { migrationsFolder: resolve(__dirname, '../drizzle') });
  console.info('✓ Migrations complete');

  // Apply post-migration SQL (triggers, materialized views).
  // Naive splitting breaks on `$$ ... $$` function bodies, so instead we shell
  // out to psql via the official Docker image. This keeps logic Postgres-faithful.
  const postSqlPath = resolve(__dirname, '../drizzle/post-migration.sql');
  try {
    await readFile(postSqlPath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      console.info('⏭ No post-migration.sql found, skipping');
      return;
    }
    throw err;
  }
  const { spawn } = await import('node:child_process');
  await new Promise<void>((res, rej) => {
    const proc = spawn(
      'docker',
      [
        'run',
        '--rm',
        '-i',
        '-v',
        `${resolve(__dirname, '../drizzle')}:/sql:ro`,
        'postgres:17',
        'psql',
        databaseUrl!,
        '-v',
        'ON_ERROR_STOP=1',
        '-f',
        '/sql/post-migration.sql',
      ],
      { stdio: 'inherit' },
    );
    proc.on('exit', (code) =>
      code === 0
        ? res()
        : rej(new Error(`docker psql exited with code ${code}`)),
    );
  });
  console.info('✓ Post-migration SQL applied');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
