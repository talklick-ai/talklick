import type { Context } from 'hono';
import { createSql, type Sql } from '../db';
import type { HonoEnv } from '../env';

/**
 * Per-request SQL client, cached on the Hono context so repeated calls
 * within one request share the same `neon()` instance.
 *
 *   const sql = getSql(c);
 *   const rows = await sql<DbActor[]>`SELECT * FROM actors WHERE id = ${id}`;
 *
 * The tagged template interpolates values as parameterized queries — safe
 * from SQL injection. The generic sets the row shape.
 */
export function getSql(c: Context<HonoEnv>): Sql {
  const cached = c.get('sql');
  if (cached) return cached;
  const sql = createSql(c.env.DATABASE_URL);
  c.set('sql', sql);
  return sql;
}
