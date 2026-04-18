import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

// `drizzle-kit push` workflow: we diff schema.ts against the live DB and apply
// directly, no numbered migration files. This is deliberate for early-stage
// development where the database has no valuable data and can be reset at will.
// When we need production-grade migration history, switch back to `generate`.

loadEnv({ path: resolve(__dirname, '../../../../.env.local') });

const databaseUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set in .env.local');
}

export default defineConfig({
  schema: './schema/index.ts',
  dialect: 'postgresql',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
