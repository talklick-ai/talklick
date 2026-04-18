import type { Env } from '../env';

/**
 * Thin "tap-on-the-shoulder" to every WebSocket connected to one
 * conversation's Durable Object. The payload carries only the identity
 * of the new event — the client invalidates its events query and
 * refetches the freshest page via REST. One source of truth for event
 * shape (the REST response); WS is just the signal.
 *
 * Called inside `c.executionCtx.waitUntil(...)` so the POST /messages
 * response doesn't wait on the fan-out.
 */
export async function broadcastEventToRoom(
  env: Env,
  conversationId: string,
  eventSeq: number,
): Promise<void> {
  const stubId = env.CONVERSATION_ROOMS.idFromName(conversationId);
  const stub = env.CONVERSATION_ROOMS.get(stubId);
  // Scheme/host on the URL don't matter — the DO only reads pathname.
  await stub.fetch('https://do.local/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'event',
      conversation_id: conversationId,
      event_seq: eventSeq,
    }),
  });
}
