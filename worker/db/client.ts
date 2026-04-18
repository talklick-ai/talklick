import { neon } from '@neondatabase/serverless';

/**
 * SQL client for the Worker runtime.
 *
 *   const sql = createSql(env.DATABASE_URL);
 *   const rows = await sql<DbActor[]>`SELECT * FROM actors WHERE id = ${id}`;
 *
 * This is the `neon()` HTTP driver — one statement per round-trip, no
 * connection pooling (edge is stateless), no transactions. Fits our
 * single-query-per-route style. For multi-statement admin work (reset,
 * schema apply), use `pg` directly in Node scripts.
 *
 * The tagged template interpolates values as parameterized queries — safe
 * against SQL injection. The generic sets the result type (rows array).
 */
export type Sql = <T = Record<string, unknown>[]>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T>;

export function createSql(databaseUrl: string): Sql {
  return neon(databaseUrl) as unknown as Sql;
}
