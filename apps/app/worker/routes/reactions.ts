import { schema } from '@talklick/db';
import { SetReactionInputSchema } from '@talklick/shared';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { getDb } from '../lib/db-context';
import { bumpReactionCount } from '../services/events';

export const eventReactions = new Hono<HonoEnv>();
export const actorReactions = new Hono<HonoEnv>();

// POST /v1/events/:id/reactions
eventReactions.post('/:id/reactions', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = SetReactionInputSchema.parse(await c.req.json());

  // Remove existing reaction if any
  const existing = await db
    .select()
    .from(schema.reactions)
    .where(and(eq(schema.reactions.eventId, id), eq(schema.reactions.actorId, actorId)))
    .limit(1);
  if (existing[0]) {
    if (existing[0].type === input.type) {
      return c.body(null, 204); // No change
    }
    await db
      .delete(schema.reactions)
      .where(and(eq(schema.reactions.eventId, id), eq(schema.reactions.actorId, actorId)));
    await bumpReactionCount(db, id, existing[0].type, -1);
  }

  await db.insert(schema.reactions).values({ eventId: id, actorId, type: input.type });
  await bumpReactionCount(db, id, input.type, +1);
  return c.body(null, 204);
});

// DELETE /v1/events/:id/reactions
eventReactions.delete('/:id/reactions', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const existing = await db
    .select()
    .from(schema.reactions)
    .where(and(eq(schema.reactions.eventId, id), eq(schema.reactions.actorId, actorId)))
    .limit(1);
  if (existing[0]) {
    await db
      .delete(schema.reactions)
      .where(and(eq(schema.reactions.eventId, id), eq(schema.reactions.actorId, actorId)));
    await bumpReactionCount(db, id, existing[0].type, -1);
  }
  return c.body(null, 204);
});

// POST /v1/actors/:id/reactions
actorReactions.post('/:id/reactions', async (c) => {
  const db = getDb(c);
  const reactorId = c.get('currentActorId');
  const targetId = c.req.param('id');
  const input = SetReactionInputSchema.parse(await c.req.json());

  await db
    .insert(schema.actorReactions)
    .values({ actorId: targetId, reactorId, type: input.type })
    .onConflictDoUpdate({
      target: [schema.actorReactions.actorId, schema.actorReactions.reactorId],
      set: { type: input.type },
    });
  return c.body(null, 204);
});

// DELETE /v1/actors/:id/reactions
actorReactions.delete('/:id/reactions', async (c) => {
  const db = getDb(c);
  const reactorId = c.get('currentActorId');
  const targetId = c.req.param('id');

  await db
    .delete(schema.actorReactions)
    .where(
      and(
        eq(schema.actorReactions.actorId, targetId),
        eq(schema.actorReactions.reactorId, reactorId),
      ),
    );
  return c.body(null, 204);
});
