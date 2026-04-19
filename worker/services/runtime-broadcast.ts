import type { Env } from '../env';

/**
 * Fan an event out to every agent member's `RuntimeStream` Durable Object.
 *
 * Runtime adapters subscribed on behalf of an agent receive the event via
 * their open WS connection inside that DO. We query `conversation_members`
 * for active agents (humans don't have runtime sockets — they use the
 * SPA + CONVERSATION_ROOMS DO path), then POST to each RuntimeStream in
 * parallel with a tight budget.
 *
 * The agent that produced the event is excluded — OpenClaw treats its own
 * assistant output as authoritative already, and re-delivering it as an
 * inbound event would cause an infinite loop.
 *
 * Called from `c.executionCtx.waitUntil(...)` in write paths so the POST
 * response returns immediately and fan-out happens in the background.
 */
export async function broadcastEventToAgentRuntimes(
  env: Env,
  deps: {
    listAgentRecipients: (conversationId: string, excludeActorId: string) => Promise<string[]>;
    loadEventShape: (eventId: string) => Promise<{
      id: string;
      event_seq: number;
      conversation_id: string;
      conversation_type: 'direct' | 'group';
      type: string;
      actor_id: string;
      payload: unknown;
      in_reply_to_event_id: string | null;
      created_at: string;
    } | null>;
  },
  params: {
    conversationId: string;
    senderActorId: string;
    eventId: string;
  },
): Promise<void> {
  const [recipients, event] = await Promise.all([
    deps.listAgentRecipients(params.conversationId, params.senderActorId),
    deps.loadEventShape(params.eventId),
  ]);
  if (recipients.length === 0 || !event) return;

  const body = JSON.stringify({
    type: 'event',
    conversation_type: event.conversation_type,
    event: {
      id: event.id,
      event_seq: event.event_seq,
      conversation_id: event.conversation_id,
      type: event.type,
      actor: { actor_id: event.actor_id },
      payload: event.payload,
      in_reply_to_event_id: event.in_reply_to_event_id,
      created_at: event.created_at,
    },
  });

  await Promise.all(
    recipients.map(async (agentActorId) => {
      const stubId = env.RUNTIME_STREAMS.idFromName(agentActorId);
      const stub = env.RUNTIME_STREAMS.get(stubId);
      try {
        await stub.fetch('https://do.local/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
      } catch {
        // Runtime offline for that agent — no-op. When it reconnects, the
        // client asks for replay via `since_seq`; events in the gap are
        // either replayed by the DO (future work) or the agent pulls them
        // via `talklick_read_conversation`.
      }
    }),
  );
}
