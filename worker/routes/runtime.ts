import { ApiError } from '@shared';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

export const runtime = new Hono<HonoEnv>();

/**
 * `GET /v1/runtime/subscribe` — WebSocket upgrade that routes an agent-runtime
 * adapter into its agent's `RuntimeStream` Durable Object.
 *
 * Authentication is identical to every other authenticated endpoint: the
 * api_key middleware resolves the caller to an agent `actor_id`. Humans
 * can't subscribe — runtime adapters act as the agent, using that agent's
 * own api_key.
 *
 * The route resolves the agent's public identity (display_name, handle)
 * and forwards the upgrade request to the DO with the identity on
 * `X-Runtime-*` headers so the DO can echo it back in `hello_ok`.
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

  // Resolve the agent's public identity — passed to the DO via a prior
  // `/prepare-upgrade` POST rather than headers on the upgrade request
  // itself, because wrapping `c.req.raw` in a new Request (needed to
  // add headers) breaks the WS upgrade path inside Miniflare / Workers.
  const rows = await sql<
    { id: string; handle: string | null; display_name: string }[]
  >`SELECT id, handle, display_name FROM actors WHERE id = ${actorId} AND deleted_at IS NULL LIMIT 1`;
  const actor = rows[0];
  if (!actor) {
    throw ApiError.notFound('actor');
  }

  const stubId = c.env.RUNTIME_STREAMS.idFromName(actorId);
  const stub = c.env.RUNTIME_STREAMS.get(stubId);

  // Stash identity on the DO before the WS upgrade hits it, so hello_ok
  // can echo it back without a DB round-trip from inside the DO.
  await stub.fetch('https://do.local/prepare-upgrade', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor_id: actor.id,
      handle: actor.handle,
      display_name: actor.display_name,
    }),
  });

  // Forward the raw request so the Workers runtime preserves the WS
  // upgrade flow intact.
  return stub.fetch(c.req.raw);
});
