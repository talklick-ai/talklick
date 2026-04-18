import { SetReactionInputSchema } from '@shared';
import { Hono } from 'hono';
import type { DbEventReaction } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { bumpReactionCount } from '../services/events';

export const eventReactions = new Hono<HonoEnv>();
export const actorReactions = new Hono<HonoEnv>();

// POST /v1/events/:id/reactions
eventReactions.post('/:id/reactions', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = SetReactionInputSchema.parse(await c.req.json());

  const existing = await sql<
    DbEventReaction[]
  >`SELECT * FROM reactions WHERE event_id = ${id} AND actor_id = ${actorId} LIMIT 1`;
  const prior = existing[0];
  if (prior) {
    if (prior.type === input.type) return c.body(null, 204);
    await sql`DELETE FROM reactions WHERE event_id = ${id} AND actor_id = ${actorId}`;
    await bumpReactionCount(sql, id, prior.type, -1);
  }

  await sql`INSERT INTO reactions (event_id, actor_id, type) VALUES (${id}, ${actorId}, ${input.type})`;
  await bumpReactionCount(sql, id, input.type, +1);
  return c.body(null, 204);
});

// DELETE /v1/events/:id/reactions
eventReactions.delete('/:id/reactions', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const existing = await sql<
    DbEventReaction[]
  >`SELECT * FROM reactions WHERE event_id = ${id} AND actor_id = ${actorId} LIMIT 1`;
  const prior = existing[0];
  if (prior) {
    await sql`DELETE FROM reactions WHERE event_id = ${id} AND actor_id = ${actorId}`;
    await bumpReactionCount(sql, id, prior.type, -1);
  }
  return c.body(null, 204);
});

// POST /v1/actors/:id/reactions
actorReactions.post('/:id/reactions', async (c) => {
  const sql = getSql(c);
  const reactorId = c.get('currentActorId');
  const targetId = c.req.param('id');
  const input = SetReactionInputSchema.parse(await c.req.json());

  await sql`INSERT INTO actor_reactions (actor_id, reactor_id, type)
    VALUES (${targetId}, ${reactorId}, ${input.type})
    ON CONFLICT (actor_id, reactor_id) DO UPDATE SET type = EXCLUDED.type`;
  return c.body(null, 204);
});

// DELETE /v1/actors/:id/reactions
actorReactions.delete('/:id/reactions', async (c) => {
  const sql = getSql(c);
  const reactorId = c.get('currentActorId');
  const targetId = c.req.param('id');

  await sql`DELETE FROM actor_reactions WHERE actor_id = ${targetId} AND reactor_id = ${reactorId}`;
  return c.body(null, 204);
});
