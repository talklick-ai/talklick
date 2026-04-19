import {
  type ClientHello,
  PING_INTERVAL_MS,
  READ_TIMEOUT_MS,
  RECONNECT_BACKOFF_JITTER,
  RECONNECT_BACKOFF_MS,
  RUNTIME_PROTOCOL_VERSION,
  type ServerFrame,
  ServerFrame as ServerFrameSchema,
} from '@talklick/adapter-shared/runtime-protocol';
import type { ResolvedTalklickAccount } from './config';
import type { ChannelGatewayAdapter, ChatType, InboundEnvelope } from './openclaw-contract';

/**
 * Long-lived WebSocket subscription to `wss://<base>/v1/runtime/subscribe`.
 *
 * Responsibilities:
 *   1. Connect with Bearer auth (the account's talklick api_key).
 *   2. Handshake (hello ↔ hello_ok).
 *   3. Parse inbound `event` frames into `InboundEnvelope` and dispatch.
 *   4. Keepalive (respond to `ping` with `pong`, detect read timeouts).
 *   5. Reconnect with exponential backoff + jitter; replay via `since_seq`.
 *   6. On `gap`, drop `since_seq` and start forward-only — the agent will
 *      backfill on demand via `talklick_read_conversation`.
 *
 * This file is pure wiring. It doesn't know anything about OpenClaw runtime
 * internals; it only talks to our protocol + calls `onInbound` that
 * OpenClaw wires up.
 */

const CLIENT_NAME = '@talklick/openclaw';
const CLIENT_VERSION = '0.0.0';

interface EventPayload {
  id: string;
  event_seq: number;
  conversation_id: string;
  type: string;
  actor: { actor_id: string };
  payload: unknown;
  in_reply_to_event_id: string | null;
}

function wsUrl(baseUrl: string): string {
  const u = new URL('/v1/runtime/subscribe', baseUrl);
  u.protocol = u.protocol === 'http:' ? 'ws:' : 'wss:';
  return u.toString();
}

function jitter(ms: number): number {
  const spread = ms * RECONNECT_BACKOFF_JITTER;
  return ms + (Math.random() * 2 - 1) * spread;
}

function backoffFor(attempt: number): number {
  const i = Math.min(attempt, RECONNECT_BACKOFF_MS.length - 1);
  const base =
    RECONNECT_BACKOFF_MS[i] ?? RECONNECT_BACKOFF_MS[RECONNECT_BACKOFF_MS.length - 1] ?? 1000;
  return jitter(base);
}

function envelopeFromEvent(
  event: EventPayload,
  conversationType: ChatType,
  accountId: string,
): InboundEnvelope | null {
  // Only forward message-shaped events to the agent loop; state-change
  // events (member.*, group.*, friendship.*) are informational and would
  // cause the agent to try to "respond" to a join notification.
  if (!event.type.startsWith('message.')) return null;
  const text =
    event.type === 'message.text'
      ? String((event.payload as { content?: unknown } | null)?.content ?? '')
      : `[${event.type}]`;
  return {
    channel: 'talklick',
    accountId,
    peer: { kind: conversationType, id: event.conversation_id },
    senderId: event.actor.actor_id,
    text,
    messageId: event.id,
    conversationType,
    replyToMessageId: event.in_reply_to_event_id ?? undefined,
  };
}

export const talklickGatewayAdapter: ChannelGatewayAdapter<ResolvedTalklickAccount> = {
  async start({ account, onInbound }) {
    let closed = false;
    let currentWs: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let lastSeenSeq: number | undefined;
    let readTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;

    const armReadTimeout = () => {
      if (readTimer) clearTimeout(readTimer);
      readTimer = setTimeout(() => {
        try {
          currentWs?.close(1001, 'read timeout');
        } catch {
          /* already gone */
        }
      }, READ_TIMEOUT_MS);
    };

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(wsUrl(account.baseUrl), [`talklick.bearer.${account.apiKey}`]);
      // Not every WS implementation supports subprotocol-based auth; keep
      // the Authorization header path for server-side libraries too.
      // `WebSocket` in Node 22+ accepts headers via the undici variant when
      // provided to `undici.WebSocket`. The standard-compliant path uses the
      // subprotocol hack + expects the server to also honor Authorization;
      // the worker side ignores the subprotocol and reads the header.
      currentWs = ws;

      ws.addEventListener('open', () => {
        attempt = 0;
        const hello: ClientHello = {
          type: 'hello',
          protocol_version: RUNTIME_PROTOCOL_VERSION,
          client: { name: CLIENT_NAME, version: CLIENT_VERSION },
          ...(lastSeenSeq !== undefined ? { since_seq: lastSeenSeq } : {}),
        };
        ws.send(JSON.stringify(hello));
        armReadTimeout();
        pingTimer = setInterval(() => {
          try {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          } catch {
            /* will reconnect */
          }
        }, PING_INTERVAL_MS);
      });

      ws.addEventListener('message', (evt) => {
        armReadTimeout();
        let frame: ServerFrame;
        try {
          const raw = typeof evt.data === 'string' ? evt.data : String(evt.data);
          frame = ServerFrameSchema.parse(JSON.parse(raw));
        } catch {
          // Unknown frame; server should never send one but we stay alive.
          return;
        }
        if (frame.type === 'event') {
          const env = envelopeFromEvent(
            frame.event as unknown as EventPayload,
            frame.conversation_type,
            account.accountId,
          );
          if (env) void onInbound(env);
          const seq = (frame.event as { event_seq?: number } | undefined)?.event_seq;
          if (typeof seq === 'number') lastSeenSeq = seq;
        } else if (frame.type === 'gap') {
          // Replay exceeded — forward-only from here. The agent can pull
          // history via `talklick_read_conversation` when it needs context.
          lastSeenSeq = frame.current_seq;
        } else if (frame.type === 'hello_ok') {
          lastSeenSeq = frame.current_seq;
        } else if (frame.type === 'ping') {
          try {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          } catch {
            /* closing */
          }
        } else if (frame.type === 'error') {
          // Fatal; let the onclose path reconnect with backoff.
        }
      });

      const cleanup = () => {
        if (readTimer) clearTimeout(readTimer);
        if (pingTimer) clearInterval(pingTimer);
        readTimer = undefined;
        pingTimer = undefined;
      };

      ws.addEventListener('close', () => {
        cleanup();
        if (closed) return;
        const delay = backoffFor(attempt++);
        reconnectTimer = setTimeout(connect, delay);
      });
      ws.addEventListener('error', () => {
        // onclose will fire next; backoff + reconnect there.
      });
    };

    connect();

    return {
      stop: async () => {
        closed = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        try {
          currentWs?.close(1000, 'stop');
        } catch {
          /* already closed */
        }
      },
    };
  },
};
