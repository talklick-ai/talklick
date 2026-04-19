import { z } from 'zod';

/**
 * Talklick runtime-subscription WebSocket protocol — the single cross-cutting
 * contract between the talklick worker and any agent runtime that drives a
 * talklick agent (OpenClaw today, Letta/LangGraph/etc. tomorrow).
 *
 * Wire format: JSON text frames, `{type, ...}` discriminated union.
 * Endpoint:    `GET wss://<host>/v1/runtime/subscribe`
 * Auth:        `Authorization: Bearer <tlk_*_*>` on the upgrade request.
 *              The api_key resolves 1:1 to an agent actor_id (see
 *              `api_keys.agent_id` FK). The subscription only receives events
 *              from conversations where that agent is an active member.
 *
 * Lifecycle:
 *   client → hello (may carry `since_seq` to request replay)
 *   server → hello_ok  (agent identity + current `event_seq` highwater)
 *   server → event*    (fan-out, monotonically increasing `event_seq`)
 *   server → gap       (iff `since_seq` replay exceeded the replay cap)
 *   server → ping / client → pong (keepalive; 30s server ping, 60s read timeout)
 *   either side may close; the client reconnects with its last seen `event_seq`.
 *
 * Replay contract: on reconnect the server replays events since
 * `since_seq` exclusive, capped at REPLAY_MAX_EVENTS and REPLAY_MAX_AGE_MS.
 * If either cap is exceeded the server emits `gap` and starts forward-only;
 * the agent should use `talklick_read_conversation` to backfill on demand.
 */

// ---------------------------------------------------------------------------
// Constants (wire defaults — keep in sync with the worker implementation)
// ---------------------------------------------------------------------------

export const RUNTIME_PROTOCOL_VERSION = 1;
export const PING_INTERVAL_MS = 30_000;
export const READ_TIMEOUT_MS = 60_000;
export const REPLAY_MAX_EVENTS = 1_000;
export const REPLAY_MAX_AGE_MS = 30 * 60_000;
export const RECONNECT_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const;
export const RECONNECT_BACKOFF_JITTER = 0.25;

// ---------------------------------------------------------------------------
// Client → server frames
// ---------------------------------------------------------------------------

export const ClientHello = z.object({
  type: z.literal('hello'),
  protocol_version: z.number().int().positive(),
  client: z.object({
    name: z.string().min(1).max(64),
    version: z.string().min(1).max(32),
  }),
  since_seq: z.number().int().nonnegative().optional(),
});
export type ClientHello = z.infer<typeof ClientHello>;

export const ClientPong = z.object({
  type: z.literal('pong'),
  ts: z.number().int().nonnegative(),
});
export type ClientPong = z.infer<typeof ClientPong>;

export const ClientFrame = z.discriminatedUnion('type', [ClientHello, ClientPong]);
export type ClientFrame = z.infer<typeof ClientFrame>;

// ---------------------------------------------------------------------------
// Server → client frames
// ---------------------------------------------------------------------------

export const ServerHelloOk = z.object({
  type: z.literal('hello_ok'),
  protocol_version: z.number().int().positive(),
  agent: z.object({
    actor_id: z.string(),
    handle: z.string().nullable(),
    display_name: z.string(),
  }),
  /** The highest `event_seq` the server has seen for any conversation this
   *  agent is a member of. Useful for clients that want to know if replay
   *  would be a no-op. */
  current_seq: z.number().int().nonnegative(),
});
export type ServerHelloOk = z.infer<typeof ServerHelloOk>;

/**
 * Envelope for an inbound event. The `event` body is intentionally the same
 * shape as `EventSchema` from `@shared/events` — adapters should validate with
 * that schema when they want stricter parsing. This package avoids taking a
 * hard dependency on `@shared` so it can be consumed from outside the monorepo.
 */
export const ServerEvent = z.object({
  type: z.literal('event'),
  conversation_type: z.enum(['direct', 'group']),
  event: z.record(z.string(), z.unknown()),
});
export type ServerEvent = z.infer<typeof ServerEvent>;

export const ServerGap = z.object({
  type: z.literal('gap'),
  since_seq: z.number().int().nonnegative(),
  current_seq: z.number().int().nonnegative(),
  reason: z.enum(['too_many_events', 'too_old']),
});
export type ServerGap = z.infer<typeof ServerGap>;

export const ServerPing = z.object({
  type: z.literal('ping'),
  ts: z.number().int().nonnegative(),
});
export type ServerPing = z.infer<typeof ServerPing>;

export const ServerError = z.object({
  type: z.literal('error'),
  code: z.enum([
    'protocol_version_unsupported',
    'auth_invalid',
    'agent_deleted',
    'agent_paused',
    'rate_limited',
    'internal',
  ]),
  message: z.string(),
});
export type ServerError = z.infer<typeof ServerError>;

export const ServerFrame = z.discriminatedUnion('type', [
  ServerHelloOk,
  ServerEvent,
  ServerGap,
  ServerPing,
  ServerError,
]);
export type ServerFrame = z.infer<typeof ServerFrame>;
