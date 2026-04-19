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
import WS from 'ws';
import type { ResolvedTalklickAccount } from './config';
import { shouldSuppress } from './no-reply';
import type {
  ChannelGatewayAdapter,
  ChannelRuntime,
  ChatType,
  InboundEnvelope,
} from './openclaw-contract';
import { clientFor } from './rest';

/**
 * Long-lived WebSocket subscription to `wss://<base>/v1/runtime/subscribe`,
 * wrapped to OpenClaw's `ChannelGatewayAdapter` contract. Follows the
 * DingTalk third-party plugin convention: `startAccount` awaits first WS
 * open, flips account status to `running`, then blocks for the account's
 * lifetime. Returning earlier trips OpenClaw's connect-grace path and
 * loops auto-restart.
 *
 * Inbound flow: each `message.*` event becomes a `MsgContext` via the
 * runtime surface, then `channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher`
 * runs an agent turn whose `deliver` callback POSTs the reply back to
 * talklick via REST.
 */

const CLIENT_NAME = '@talklick/adapter-openclaw';
const CLIENT_VERSION = '0.0.0';
const FIRST_OPEN_TIMEOUT_MS = 15_000;

interface GatewayLog {
  info?: (m: string) => void;
  warn?: (m: string) => void;
}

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

function backoffFor(attempt: number): number {
  const i = Math.min(attempt, RECONNECT_BACKOFF_MS.length - 1);
  const base =
    RECONNECT_BACKOFF_MS[i] ?? RECONNECT_BACKOFF_MS[RECONNECT_BACKOFF_MS.length - 1] ?? 1000;
  const spread = base * RECONNECT_BACKOFF_JITTER;
  return base + (Math.random() * 2 - 1) * spread;
}

function envelopeFromEvent(
  event: EventPayload,
  conversationType: ChatType,
  accountId: string,
): InboundEnvelope | null {
  if (event.type !== 'message.text') return null;
  const text = String((event.payload as { content?: unknown } | null)?.content ?? '');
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

// ---------------------------------------------------------------------------
// One attempt: open → handshake → deliver events until close
// ---------------------------------------------------------------------------

interface OpenOnceParams {
  account: ResolvedTalklickAccount;
  sinceSeq: number | undefined;
  onFirstOpen: () => void;
  onEvent: (env: InboundEnvelope, eventSeq: number) => void;
  log?: GatewayLog;
  abortSignal: AbortSignal;
}

/** Open one WebSocket attempt. Returns a promise that resolves when the
 *  socket closes (normally or via abort) — never rejects. The `onFirstOpen`
 *  callback fires exactly once per successful attempt. */
function openOnce(params: OpenOnceParams): Promise<void> {
  const { account, sinceSeq, onFirstOpen, onEvent, log, abortSignal } = params;

  return new Promise<void>((resolve) => {
    // `ws` package, not Node's built-in WebSocket — we need to set
    // Authorization headers on the upgrade request, which the native
    // constructor doesn't support.
    const ws = new WS(wsUrl(account.baseUrl), {
      headers: { authorization: `Bearer ${account.apiKey}` },
    });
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

    ws.on('open', () => {
      const hello: ClientHello = {
        type: 'hello',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        client: { name: CLIENT_NAME, version: CLIENT_VERSION },
        ...(sinceSeq !== undefined ? { since_seq: sinceSeq } : {}),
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
      onFirstOpen();
    });

    ws.on('message', (raw) => {
      armReadTimeout();
      let frame: ServerFrame;
      try {
        frame = ServerFrameSchema.parse(JSON.parse(raw.toString()));
      } catch {
        return;
      }
      if (frame.type === 'event') {
        const env = envelopeFromEvent(
          frame.event as unknown as EventPayload,
          frame.conversation_type,
          account.accountId,
        );
        const seq = (frame.event as { event_seq?: number } | undefined)?.event_seq;
        if (env && typeof seq === 'number') onEvent(env, seq);
      } else if (frame.type === 'ping') {
        try {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        } catch {
          /* closing */
        }
      } else if (frame.type === 'error') {
        log?.warn?.(`[talklick:${account.accountId}] server error: ${frame.message}`);
      }
      // `hello_ok` and `gap` carry a `current_seq` but we advance our
      // replay anchor from `event` frames only — that's what the server
      // acknowledges on reconnect.
    });

    ws.on('close', (code, reason) => {
      log?.warn?.(
        `[talklick:${account.accountId}] WS closed code=${code} reason=${reason?.toString() || '(none)'}`,
      );
      cleanup();
      abortSignal.removeEventListener('abort', onAbort);
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    ws.on('error', (err) => {
      log?.warn?.(`[talklick:${account.accountId}] WS error: ${err.message}`);
    });
  });
}

// ---------------------------------------------------------------------------
// Reconnect loop (public — used directly by the live-protocol test)
// ---------------------------------------------------------------------------

export interface RunConnectionParams {
  account: ResolvedTalklickAccount;
  abortSignal: AbortSignal;
  onInbound: (env: InboundEnvelope) => void | Promise<void>;
  onFirstOpen?: () => void;
  log?: GatewayLog;
}

export async function runConnection(params: RunConnectionParams): Promise<void> {
  const { account, abortSignal, onInbound, onFirstOpen, log } = params;
  let attempt = 0;
  let lastSeenSeq: number | undefined;
  let firstOpenFired = false;

  while (!abortSignal.aborted) {
    await openOnce({
      account,
      sinceSeq: lastSeenSeq,
      abortSignal,
      log,
      onFirstOpen: () => {
        attempt = 0;
        if (!firstOpenFired) {
          firstOpenFired = true;
          onFirstOpen?.();
        }
      },
      onEvent: (env, seq) => {
        lastSeenSeq = seq;
        void onInbound(env);
      },
    });

    if (abortSignal.aborted) return;
    const delay = backoffFor(attempt++);
    await new Promise((r) => setTimeout(r, delay));
  }
}

// ---------------------------------------------------------------------------
// OpenClaw-contract bridging
// ---------------------------------------------------------------------------

/** Build the minimal MsgContext OpenClaw's dispatch path expects. */
function buildMsgContext(env: InboundEnvelope, sessionKey: string | undefined) {
  return {
    Body: env.text,
    CommandBody: env.text,
    RawBody: env.text,
    BodyForAgent: env.text,
    BodyForCommands: env.text,
    From: env.senderId,
    To: env.peer.id,
    MessageSid: env.messageId,
    AccountId: env.accountId,
    ChatType: env.peer.kind,
    IsGroup: env.peer.kind === 'group',
    ...(env.replyToMessageId ? { ReplyToId: env.replyToMessageId } : {}),
    ...(sessionKey ? { SessionKey: sessionKey } : {}),
    // `CommandAuthorized` is deliberately not set — we declare
    // `nativeCommands: false` in capabilities, so there's no command
    // plane here to authorize. Leaving it unset defers to OpenClaw's
    // default (non-authorized), matching the channel's capability claim.
  };
}

async function handleInbound(params: {
  env: InboundEnvelope;
  account: ResolvedTalklickAccount;
  cfg: unknown;
  channelRuntime: ChannelRuntime;
  log?: GatewayLog;
}): Promise<void> {
  const { env, account, cfg, channelRuntime, log } = params;
  const { routing, reply, session } = channelRuntime;
  if (!routing || !reply) {
    log?.warn?.(`[talklick:${account.accountId}] channelRuntime missing routing/reply surface`);
    return;
  }

  const route = routing.resolveAgentRoute({
    cfg,
    channel: 'talklick',
    accountId: account.accountId,
    peer: env.peer,
  });
  if (!route.agentId) {
    log?.warn?.(
      `[talklick:${account.accountId}] no agent route for peer ${env.peer.kind}:${env.peer.id}`,
    );
    return;
  }

  const msgCtx = buildMsgContext(env, route.sessionKey);

  if (session?.resolveStorePath && session.recordInboundSession) {
    try {
      const storePath = session.resolveStorePath(
        (cfg as { session?: { store?: unknown } } | undefined)?.session?.store,
        { agentId: route.agentId },
      );
      await session.recordInboundSession({
        storePath,
        sessionKey: route.sessionKey,
        ctx: msgCtx,
        updateLastRoute: {
          sessionKey: route.mainSessionKey,
          channel: 'talklick',
          to: env.peer.id,
          accountId: account.accountId,
        },
      });
    } catch (err) {
      log?.warn?.(`[talklick:${account.accountId}] recordInboundSession failed: ${String(err)}`);
    }
  }

  const finalized = reply.finalizeInboundContext(msgCtx);
  const client = clientFor(account);

  try {
    await reply.dispatchReplyWithBufferedBlockDispatcher({
      ctx: finalized,
      cfg,
      dispatcherOptions: {
        deliver: async (payload) => {
          if (shouldSuppress({ accountId: account.accountId, peer: env.peer }, payload)) {
            log?.info?.(`[talklick:${account.accountId}] reply suppressed for ${env.messageId}`);
            return;
          }
          const text = (payload.text ?? '').trim();
          await client.sendMessage(env.peer.id, {
            type: 'message.text',
            payload: { content: text, formatting: 'plain' },
          });
        },
        onSkip: ({ reason }) => {
          log?.info?.(
            `[talklick:${account.accountId}] dispatch skipped (${reason}) for ${env.messageId}`,
          );
        },
        onError: (err) => {
          log?.warn?.(`[talklick:${account.accountId}] dispatch error: ${String(err)}`);
        },
      },
    });
  } catch (err) {
    log?.warn?.(
      `[talklick:${account.accountId}] dispatchReply failed for ${env.messageId}: ${String(err)}`,
    );
  }
}

export const talklickGatewayAdapter: ChannelGatewayAdapter<ResolvedTalklickAccount> = {
  async startAccount(ctx) {
    const patchStatus = (patch: Record<string, unknown>) => {
      ctx.setStatus({ ...(ctx.getStatus?.() ?? {}), accountId: ctx.accountId, ...patch });
    };

    patchStatus({ lastStartAt: Date.now(), configured: true, enabled: true });

    const localAbort = new AbortController();
    const composedSignal = AbortSignal.any([ctx.abortSignal, localAbort.signal]);
    let stopped = false;
    let onLifetimeEnd: (() => void) | undefined;
    const lifetimeEnded = new Promise<void>((resolve) => {
      onLifetimeEnd = resolve;
    });
    const stop = () => {
      if (stopped) return;
      stopped = true;
      localAbort.abort();
      onLifetimeEnd?.();
      patchStatus({ running: false, connected: false, lastStopAt: Date.now() });
    };
    composedSignal.addEventListener('abort', stop, { once: true });

    let onFirstOpenResolve: (() => void) | undefined;
    let onFirstOpenReject: ((err: Error) => void) | undefined;
    const firstOpen = new Promise<void>((resolve, reject) => {
      onFirstOpenResolve = resolve;
      onFirstOpenReject = reject;
    });
    const firstOpenTimeout = setTimeout(
      () => onFirstOpenReject?.(new Error('timed out waiting for WS open')),
      FIRST_OPEN_TIMEOUT_MS,
    );

    // Kick subscription off. `runConnection` resolves only on abort.
    runConnection({
      account: ctx.account,
      abortSignal: composedSignal,
      log: ctx.log,
      onFirstOpen: () => {
        clearTimeout(firstOpenTimeout);
        onFirstOpenResolve?.();
      },
      onInbound: async (env) => {
        patchStatus({ lastEventAt: Date.now(), lastInboundAt: Date.now() });
        if (!ctx.channelRuntime) {
          ctx.log?.info?.(
            `[talklick:${ctx.accountId}] inbound ${env.messageId} (no channelRuntime — skipping dispatch)`,
          );
          return;
        }
        await handleInbound({
          env,
          account: ctx.account,
          cfg: ctx.cfg,
          channelRuntime: ctx.channelRuntime,
          log: ctx.log,
        });
      },
    })
      .catch(() => {
        /* reconnect + log handled inside runConnection */
      })
      .finally(() => {
        onLifetimeEnd?.();
      });

    try {
      await firstOpen;
    } catch (err) {
      ctx.log?.warn?.(
        `[talklick:${ctx.accountId}] startAccount: first-open wait failed: ${(err as Error).message}`,
      );
      stop();
      throw err;
    }

    patchStatus({
      running: true,
      connected: true,
      linked: true,
      configured: true,
      enabled: true,
      healthState: 'healthy',
      lastConnectedAt: Date.now(),
      lastEventAt: Date.now(),
    });

    // Stay pending for the lifetime of the account — matches DingTalk
    // third-party convention. Returning earlier would trip the gateway's
    // connect-grace path and loop auto-restart.
    await lifetimeEnded;
    return { stop };
  },

  async stopAccount() {
    // `abortSignal` on the gateway context is the canonical stop channel;
    // by the time this runs, the abort has already fired. No-op keeps us
    // idempotent across OpenClaw's reload paths.
  },
};
