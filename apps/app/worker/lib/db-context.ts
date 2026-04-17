import { createDb, type Database } from '@talklick/db';
import type { Context } from 'hono';
import type { HonoEnv } from '../env';

export type Db = Database;

/**
 * Per-request DB client, cached on the Hono context so repeated calls within
 * one request share a single connection handle.
 */
export function getDb(c: Context<HonoEnv>): Db {
  const cached = c.get('db');
  if (cached) return cached;
  const db = createDb(c.env.DATABASE_URL);
  c.set('db', db);
  return db;
}
