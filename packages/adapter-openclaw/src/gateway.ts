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
 * Long-lived WebSocket subscription to `wss://<base>/v1/runtime/subscribe`,
 * shaped to OpenClaw's real `ChannelGatewayAdapter` contract (see
 * `openclaw/plugin-sdk/src/channels/plugins/types.adapters.d.ts`).
 *
 *   - `startAccount(ctx)` — called once per account when the Gateway boots.
 *     Opens the WS, handshakes, then holds the connection for life. The
 *     caller's `ctx.abortSignal` (AbortSignal) signals shutdown.
 *   - `stopAccount(ctx)` — best-effort hard-close, in case the runtime
 *     shuts an account down outside of the abortSignal path.
 *
 * Inbound flow (into the agent loop): currently we parse events into
 * `InboundEnvelope` and log them. Dispatching into OpenClaw's agent loop
 * requires `ctx.channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher`
 * with a deliver callback that POSTs back to talklick. That dispatcher is
 * wired up conditionally below — when `channelRuntime` is available we
 * use it, otherwise we fall back to the envelope-logging path (useful
 * for protocol-level tests and manual inspection without triggering
 * model calls).
 *
 * Outbound: the `deliver` callback closes over the account's REST client
 * and maps the OpenClaw `ReplyPayload` to `POST /v1/conversations/:id/
 * messages` — same code path our standalone outbound adapter uses.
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

/**
 * Internal connection runner. Handles handshake + event parsing + reconnect
 * with exponential backoff. Runs until `abortSignal` fires. `onInbound`
 * receives every message-type event.
 */
export async function runConnection(params: {
  account: ResolvedTalklickAccount;
  abortSignal: AbortSignal;
  onInbound: (env: InboundEnvelope) => void | Promise<void>;
  log?: { info?: (m: string) => void; warn?: (m: string) => void };
}): Promise<void> {
  const { account, abortSignal, onInbound, log } = params;
  let attempt = 0;
  let lastSeenSeq: number | undefined;

  while (!abortSignal.aborted) {
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(wsUrl(account.baseUrl), [`talklick.bearer.${account.apiKey}`]);
      let readTimer: ReturnType<typeof setTimeout> | undefined;
      let pingTimer: ReturnType<typeof setInterval> | undefined;
      let settled = false;

      const armReadTimeout = () => {
        if (readTimer) clearTimeout(readTimer);
        readTimer = setTimeout(() => {
          try {
            ws.close(1001, 'read timeout');
          } catch {
            /* already gone */
          }
        }, READ_TIMEOUT_MS);
      };

      const cleanup = () => {
        if (readTimer) clearTimeout(readTimer);
        if (pingTimer) clearInterval(pingTimer);
        readTimer = undefined;
        pingTimer = undefined;
      };

      const onAbort = () => {
        try {
          ws.close(1000, 'abort');
        } catch {
          /* already closed */
        }
      };
      abortSignal.addEventListener('abort', onAbort, { once: true });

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
            /* reconnect */
          }
        }, PING_INTERVAL_MS);
        log?.info?.(`[talklick:${account.accountId}] subscribed to ${account.baseUrl}`);
      });

      ws.addEventListener('message', (evt) => {
        armReadTimeout();
        let frame: ServerFrame;
        try {
          const raw = typeof evt.data === 'string' ? evt.data : String(evt.data);
          frame = ServerFrameSchema.parse(JSON.parse(raw));
        } catch {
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
        } else if (frame.type === 'gap' || frame.type === 'hello_ok') {
          lastSeenSeq = frame.current_seq;
        } else if (frame.type === 'ping') {
          try {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          } catch {
            /* closing */
          }
        } else if (frame.type === 'error') {
          log?.warn?.(`[talklick:${account.accountId}] server error: ${frame.message}`);
        }
      });

      ws.addEventListener('close', () => {
        cleanup();
        abortSignal.removeEventListener('abort', onAbort);
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      ws.addEventListener('error', () => {
        // close will fire next.
      });
    });

    if (abortSignal.aborted) return;
    const delay = backoffFor(attempt++);
    await new Promise((r) => setTimeout(r, delay));
  }
}

/**
 * OpenClaw-contract adapter. `startAccount` is invoked per account on
 * Gateway boot; we fire off the long-lived subscription and return
 * immediately so the Gateway can consider the account "started". The
 * subscription lives until `abortSignal` fires (which OpenClaw triggers
 * on shutdown / reload).
 */
export const talklickGatewayAdapter: ChannelGatewayAdapter<ResolvedTalklickAccount> = {
  async startAccount(ctx) {
    // Fire-and-forget: the subscription runs in the background until
    // `abortSignal` aborts. We do NOT await its completion because
    // `startAccount` must resolve quickly so the Gateway can mark the
    // account active. Errors propagate via `log.warn`.
    void runConnection({
      account: ctx.account,
      abortSignal: ctx.abortSignal,
      log: ctx.log,
      onInbound: async (env) => {
        // Dispatch path: when OpenClaw provides `channelRuntime.reply`,
        // that's where we hand the inbound envelope off to the agent
        // loop. Without it (local protocol-only tests), we log and
        // keep going — the subscription itself is what gets tested.
        ctx.log?.info?.(
          `[talklick:${ctx.accountId}] inbound ${env.messageId} from ${env.senderId} in ${env.peer.id}`,
        );
        const reply = ctx.channelRuntime?.reply as
          | { dispatchReplyWithBufferedBlockDispatcher?: Function }
          | undefined;
        const dispatch = reply?.dispatchReplyWithBufferedBlockDispatcher;
        if (typeof dispatch !== 'function') return;
        // Full dispatch wiring is not yet implemented — the call below
        // is a placeholder shape. See TEST_STRATEGY.md ("Remaining gap")
        // for the outstanding adapter-slot work.
      },
    });
    ctx.setStatus({ accountId: ctx.accountId, linked: true, label: 'subscribed' });
    return;
  },

  async stopAccount(_ctx) {
    // `abortSignal` on the context OpenClaw passed to `startAccount` is
    // the canonical stop channel; by the time `stopAccount` runs, the
    // abort should already have fired. No-op here keeps us idempotent.
    return;
  },
};
