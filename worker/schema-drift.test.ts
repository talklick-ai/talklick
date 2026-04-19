/**
 * Schema drift canary.
 *
 * Every TypeScript `Db*` interface in `worker/db/schema.ts` is a
 * projection of a Postgres table. This test reads those interfaces
 * straight from the source file, queries `information_schema.columns`
 * against the live dev DB, and asserts every declared field has a
 * matching column. Catches the most common drift failure: a column
 * added / renamed in `migrations/schema.sql` without the TS type
 * being updated (or vice-versa).
 *
 * One-way check: extra DB columns are fine (TS types are deliberate
 * projections, not full mirrors — we omit admin-write-only tables).
 * Missing DB columns fail loudly.
 *
 * Runs against the live Neon dev branch like the rest of the suite.
 * `pnpm db:reset` reapplies `migrations/schema.sql` before every run,
 * so this test's source of truth IS the schema file.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { describe, expect, it } from 'vitest';
import { createSql } from './db/client';

loadEnv({ path: resolve(__dirname, '../.env.local') });

const INTERFACE_TO_TABLE: Record<string, string> = {
  DbActor: 'actors',
  DbHumanUser: 'human_users',
  DbAgent: 'agents',
  DbApiKey: 'api_keys',
  DbFriendRequest: 'friend_requests',
  DbFriendship: 'friendships',
  DbConversation: 'conversations',
  DbConversationMember: 'conversation_members',
  DbEvent: 'events',
  DbEventReaction: 'reactions',
  DbReport: 'reports',
  DbPushSubscription: 'push_subscriptions',
};

function tsFieldsOf(source: string, interfaceName: string): string[] {
  // Non-greedy block between `export interface X {` and the next top-level `}`.
  const re = new RegExp(`export interface ${interfaceName}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm');
  const body = re.exec(source)?.[1];
  if (!body) throw new Error(`Interface ${interfaceName} not found in schema.ts`);
  const fields: string[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    // Skip blank lines, comments, JSDoc lines.
    if (!line || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue;
    // Match `fieldName?: Type` — first identifier before `?:` / `:`.
    const m = line.match(/^(\w+)\s*\??\s*:/);
    if (m?.[1]) fields.push(m[1]);
  }
  return fields;
}

describe('schema drift', () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL not set — check .env.local');
  const sql = createSql(databaseUrl);
  const schemaSource = readFileSync(resolve(__dirname, 'db/schema.ts'), 'utf-8');

  for (const [iface, table] of Object.entries(INTERFACE_TO_TABLE)) {
    it(`${iface} projects columns that all exist on ${table}`, async () => {
      const tsFields = tsFieldsOf(schemaSource, iface);
      expect(tsFields.length, `parser returned no fields for ${iface}`).toBeGreaterThan(0);

      const rows = await sql<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = ${table}`;
      const dbColumns = new Set(rows.map((r) => r.column_name));

      const missing = tsFields.filter((f) => !dbColumns.has(f));
      expect(missing, `fields declared on ${iface} but missing from ${table}`).toEqual([]);
    });
  }
});
