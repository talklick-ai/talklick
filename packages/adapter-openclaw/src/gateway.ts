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
import type { ChannelGatewayAdapter, ChatType, InboundEnvelope } from './openclaw-contract';
import { clientFor } from './rest';

/**
 * Long-lived WebSocket subscription to `wss://<base>/v1/runtime/subscribe`,
 * shaped to OpenClaw's real `ChannelGatewayAdapter` contract.
 *
 *   - `startAccount(ctx)` — called once per account when the Gateway boots.
 *     Opens the WS, handshakes, then holds the connection for life. The
 *     runtime's `abortSignal` signals shutdown.
 *   - `stopAccount` — no-op; abortSignal is the canonical stop channel.
 *
 * Inbound flow (into the agent loop): on each `message.*` event we build a
 * `MsgContext`, resolve the agent route via `channelRuntime.routing`, record
 * the inbound into the session store via `channelRuntime.session`, then kick
 * off `channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher` with a
 * `deliver` callback that POSTs the model's reply back to talklick via REST.
 * Mirrors the pattern bundled channels (weixin) use — using only the public
 * `ChannelRuntimeSurface` contract so this stays host-version-tolerant.
 *
 * Outbound path inside `deliver` respects the same two no-reply
 * mechanisms our standalone outbound adapter uses: an upstream
 * `suppressOutbound` flag (reserved for tool-based silence — OpenClaw
 * will wire this via the `talklick_no_reply` tool as that plumbing
 * lands) and the `[NO_REPLY]` text sentinel stripped at the deliver
 * boundary.
 */

const CLIENT_NAME = '@talklick/openclaw';
const CLIENT_VERSION = '0.0.0';
const NO_REPLY_SENTINEL = /^\s*\[NO_REPLY\]\s*$/u;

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
      // Use the `ws` package (not Node's built-in `WebSocket`) because our
      // handshake requires a Bearer `Authorization` header — Node's native
      // WebSocket constructor has no way to set arbitrary request headers.
      // `ws` accepts them via the options argument.
      const ws = new WS(wsUrl(account.baseUrl), {
        headers: {
          authorization: `Bearer ${account.apiKey}`,
        },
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

    if (abortSignal.aborted) return;
    const delay = backoffFor(attempt++);
    await new Promise((r) => setTimeout(r, delay));
  }
}

// ---------------------------------------------------------------------------
// OpenClaw-contract bridging
// ---------------------------------------------------------------------------

interface RoutingSurface {
  resolveAgentRoute: (params: {
    cfg: unknown;
    channel: string;
    accountId: string;
    peer: { kind: ChatType; id: string };
  }) => { agentId?: string; sessionKey?: string; mainSessionKey?: string };
}

interface ReplySurface {
  finalizeInboundContext: (ctx: Record<string, unknown>) => Record<string, unknown>;
  dispatchReplyWithBufferedBlockDispatcher: (params: {
    ctx: Record<string, unknown>;
    cfg: unknown;
    dispatcherOptions: {
      deliver: (
        payload: { text?: string; mediaUrls?: string[] },
        info: { kind: string },
      ) => Promise<void>;
      onSkip?: (params: { reason: string }) => void;
      onError?: (err: unknown) => void;
    };
  }) => Promise<unknown>;
}

interface SessionSurface {
  resolveStorePath?: (store: unknown, params: { agentId?: string }) => string;
  recordInboundSession?: (params: {
    storePath: string;
    sessionKey?: string;
    ctx: Record<string, unknown>;
    updateLastRoute?: {
      sessionKey?: string;
      channel: string;
      to?: string;
      accountId?: string;
    };
  }) => Promise<void>;
}

interface TalklickChannelRuntime {
  routing?: RoutingSurface;
  reply?: ReplySurface;
  session?: SessionSurface;
}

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
    ChatType: env.peer.kind === 'group' ? 'group' : 'direct',
    IsGroup: env.peer.kind === 'group',
    ...(env.replyToMessageId ? { ReplyToId: env.replyToMessageId } : {}),
    ...(sessionKey ? { SessionKey: sessionKey } : {}),
    CommandAuthorized: true,
  };
}

/**
 * Turn a single talklick inbound event into an agent turn. Called from
 * within `startAccount`'s WS loop. Short-circuits if the runtime surface
 * we need isn't on the context — in that case we still get the
 * protocol-level subscription working, just without triggering model
 * calls (the Gateway logs the missing runtime, and no reply is produced).
 */
async function handleInbound(params: {
  env: InboundEnvelope;
  account: ResolvedTalklickAccount;
  cfg: unknown;
  channelRuntime: TalklickChannelRuntime;
  log?: { info?: (m: string) => void; warn?: (m: string) => void };
}): Promise<void> {
  const { env, account, cfg, channelRuntime, log } = params;
  const routing = channelRuntime.routing;
  const reply = channelRuntime.reply;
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

  // Record the inbound into the agent's session store if that surface is
  // available. Without it the agent loop may still be able to reply based
  // on the single inbound payload but won't have persistent history. Best-
  // effort; a failure here is logged and we proceed.
  const session = channelRuntime.session;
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
          const text = (payload.text ?? '').trim();
          if (!text || NO_REPLY_SENTINEL.test(text)) {
            log?.info?.(`[talklick:${account.accountId}] reply suppressed for ${env.messageId}`);
            return;
          }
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
  /**
   * `startAccount` kicks the subscription off in the background, flips
   * the account status to `running`, and returns an `{ stop }` handle
   * immediately — matching the DingTalk / QQBot third-party convention.
   * The gateway uses this returned stop to tear us down on reload /
   * shutdown. Blocking here (or fire-and-forgetting without a handle)
   * both leave the account stuck at `configured, not running`.
   */
  async startAccount(ctx) {
    const channelRuntime = ctx.channelRuntime as TalklickChannelRuntime | undefined;
    const patchStatus = (patch: Record<string, unknown>) => {
      const current = (ctx.getStatus?.() as unknown as Record<string, unknown> | undefined) ?? {
        accountId: ctx.accountId,
      };
      (ctx.setStatus as unknown as (next: Record<string, unknown>) => void)({
        ...current,
        accountId: ctx.accountId,
        ...patch,
      });
    };

    patchStatus({ lastStartAt: Date.now(), configured: true, enabled: true });

    // Mirror DingTalk's startAccount lifecycle: await first WS open, flip
    // status to running, then block on a `nativeStopPromise` for the
    // account's lifetime. startAccount returns only when that promise
    // resolves (via `ctx.abortSignal` abort or the returned `stop()`
    // handle being invoked). Returning earlier trips the gateway's
    // channel-connect-grace path and loops auto-restart.
    const localAbort = new AbortController();
    const composedSignal = AbortSignal.any([ctx.abortSignal, localAbort.signal]);
    let stopped = false;
    let nativeStopResolve: (() => void) | undefined;
    const nativeStopPromise = new Promise<void>((resolve) => {
      nativeStopResolve = resolve;
    });
    const stopClient = () => {
      if (stopped) return;
      stopped = true;
      localAbort.abort();
      nativeStopResolve?.();
      patchStatus({ running: false, connected: false, lastStopAt: Date.now() });
    };
    composedSignal.addEventListener('abort', stopClient, { once: true });

    let firstOpenResolve: (() => void) | undefined;
    let firstOpenReject: ((err: Error) => void) | undefined;
    const firstOpenReady = new Promise<void>((resolve, reject) => {
      firstOpenResolve = resolve;
      firstOpenReject = reject;
    });
    const openTimeout = setTimeout(
      () => firstOpenReject?.(new Error('timed out waiting for WS open')),
      15_000,
    );

    const wrappedLog = {
      info: (m: string) => {
        ctx.log?.info?.(m);
        if (m.includes('subscribed to')) {
          clearTimeout(openTimeout);
          firstOpenResolve?.();
        }
      },
      warn: (m: string) => ctx.log?.warn?.(m),
    };

    // Kick the subscription off. `runConnection` only resolves on abort,
    // so we wrap it in a .finally to fire nativeStopResolve when the
    // connection loop ends for any reason.
    const runPromise = runConnection({
      account: ctx.account,
      abortSignal: composedSignal,
      log: wrappedLog,
      onInbound: async (env) => {
        patchStatus({ lastEventAt: Date.now(), lastInboundAt: Date.now() });
        if (!channelRuntime) {
          ctx.log?.info?.(
            `[talklick:${ctx.accountId}] inbound ${env.messageId} (no channelRuntime — skipping dispatch)`,
          );
          return;
        }
        await handleInbound({
          env,
          account: ctx.account,
          cfg: ctx.cfg,
          channelRuntime,
          log: ctx.log,
        });
      },
    }).finally(() => {
      nativeStopResolve?.();
    });
    // Attach a catch so an uncaught rejection from runConnection never
    // escapes as a process-level warning. We intentionally ignore the
    // error; reconnect is already handled inside runConnection.
    runPromise.catch(() => {});

    try {
      await firstOpenReady;
    } catch (err) {
      ctx.log?.warn?.(
        `[talklick:${ctx.accountId}] startAccount: first-open wait failed: ${(err as Error).message}`,
      );
      stopClient();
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

    // Stay pending for the lifetime of the account.
    await nativeStopPromise;

    return {
      stop: stopClient,
    };
  },

  async stopAccount(_ctx) {
    // `abortSignal` on the context OpenClaw passed to `startAccount` is
    // the canonical stop channel; by the time `stopAccount` runs, the
    // abort should already have fired. No-op here keeps us idempotent.
    return;
  },
};
