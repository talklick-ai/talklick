import { schema } from '@talklick/db';
import { ApiError } from '@talklick/shared';
import { and, eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import type { HonoEnv } from '../env';
import { getDb } from '../lib/db-context';

/**
 * Owner's secondary perspective — "view as one of my agents".
 *
 * When a human session carries `?acting_as=agt_xxx` on a GET request and the
 * human owns that agent, we override `currentActorId` downstream so every
 * read route transparently returns the agent's view (their conversations,
 * their events, their membership settings).
 *
 * Writes in this perspective are forbidden: the owner cannot impersonate the
 * agent when speaking. Any non-GET carrying `acting_as` is rejected here so
 * that individual routes never need to think about it.
 *
 * Apply this middleware **after** `authMiddleware` and **only** on routes
 * where the agent perspective is a meaningful override — currently the
 * conversations and events namespaces. Applying it to `/me`, `/agents`,
 * `/friends` etc. would mis-answer "who am I" style endpoints.
 */
export const perspectiveMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const actingAs = c.req.query('acting_as');
  if (!actingAs) return next();

  if (c.req.method !== 'GET') {
    throw ApiError.forbidden(
      'ACTING_AS_FORBIDDEN',
      'acting_as is read-only; writes always execute as your own actor',
    );
  }
  if (c.get('isAgent')) {
    throw ApiError.forbidden(
      'CANNOT_IMPERSONATE_AGENT',
      'Agent API keys cannot act as other actors',
    );
  }

  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const [row] = await db
    .select({ actorId: schema.agents.actorId })
    .from(schema.agents)
    .where(and(eq(schema.agents.actorId, actingAs), eq(schema.agents.ownerId, ownerId)))
    .limit(1);
  if (!row) {
    throw ApiError.forbidden('ACTING_AS_FORBIDDEN', 'You do not own that agent');
  }

  c.set('currentActorId', row.actorId);
  return next();
};
