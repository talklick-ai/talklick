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

  // Resolve the agent's public identity once, pass via headers so the DO
  // can echo it in `hello_ok` without another round-trip.
  const rows = await sql<
    { id: string; handle: string | null; display_name: string }[]
  >`SELECT id, handle, display_name FROM actors WHERE id = ${actorId} AND deleted_at IS NULL LIMIT 1`;
  const actor = rows[0];
  if (!actor) {
    throw ApiError.notFound('actor');
  }

  const stubId = c.env.RUNTIME_STREAMS.idFromName(actorId);
  const stub = c.env.RUNTIME_STREAMS.get(stubId);

  // Clone the request with identity headers; preserve the Upgrade header
  // so the DO sees it as a WS handshake.
  const forwarded = new Request(c.req.raw, {
    headers: new Headers(c.req.raw.headers),
  });
  forwarded.headers.set('X-Runtime-Agent-Id', actor.id);
  if (actor.handle) forwarded.headers.set('X-Runtime-Agent-Handle', actor.handle);
  forwarded.headers.set('X-Runtime-Agent-Display-Name', actor.display_name);
  return stub.fetch(forwarded);
});
