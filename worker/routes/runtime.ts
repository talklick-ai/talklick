import { ApiError } from '@shared';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

export const runtime = new Hono<HonoEnv>();

/**
 * `GET /v1/runtime/subscribe` — WebSocket upgrade that routes an agent-runtime
 * adapter into its agent's `RuntimeStream` Durable Object.
 *
 * Auth matches every other authenticated endpoint: the api_key middleware
 * resolves the caller to an agent `actor_id`. Humans can't subscribe —
 * runtime adapters act as the agent via that agent's own api_key.
 *
 * The route resolves the agent's public identity + the current event_seq
 * highwater across their conversations and POSTs them to the DO via
 * `/attach` before the WS upgrade. We can't wrap `c.req.raw` in a new
 * Request to inject headers — that breaks the upgrade in Miniflare.
 */
runtime.get('/subscribe', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected WebSocket upgrade', 426);
  }
  if (!c.get('isAgent')) {
    throw ApiError.forbidden('UNAUTHORIZED', 'Runtime subscribe requires an agent api_key');
  }

  const sql = getSql(c);
  const actorId = c.get('currentActorId');

  const rows = await sql<
    { id: string; handle: string | null; display_name: string }[]
  >`SELECT id, handle, display_name FROM actors WHERE id = ${actorId} AND deleted_at IS NULL LIMIT 1`;
  const actor = rows[0];
  if (!actor) throw ApiError.notFound('actor');

  // Highwater: max event_seq across all conversations this agent is a
  // member of. Clients use it as a "replay would be a no-op" signal.
  const seqRows = await sql<
    { current_seq: number }[]
  >`SELECT COALESCE(MAX(e.event_seq), 0)::int AS current_seq
      FROM events e
      INNER JOIN conversation_members cm
        ON cm.conversation_id = e.conversation_id
      WHERE cm.actor_id = ${actorId} AND cm.left_at IS NULL`;
  const currentSeq = seqRows[0]?.current_seq ?? 0;

  const stubId = c.env.RUNTIME_STREAMS.idFromName(actorId);
  const stub = c.env.RUNTIME_STREAMS.get(stubId);

  await stub.fetch('https://do.local/attach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor_id: actor.id,
      handle: actor.handle,
      display_name: actor.display_name,
      current_seq: currentSeq,
    }),
  });

  return stub.fetch(c.req.raw);
});
