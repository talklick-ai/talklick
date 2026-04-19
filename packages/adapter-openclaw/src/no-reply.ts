import type { OutboundDispatchContext, ReplyPayload } from './openclaw-contract';

/**
 * Talklick's three-layer silence contract:
 *
 *   1. Tool path — `talklick_no_reply` sets `ctx.suppressOutbound = true`.
 *   2. Sentinel path — the model emits exactly `[NO_REPLY]` (whitespace
 *      tolerant). Used when the provider didn't pick the tool route.
 *   3. Empty-text path — whitespace-only payloads are treated as silence
 *      (weak models sometimes produce these when they meant "no reply").
 *
 * All three converge on "no DB row written". This helper centralizes the
 * decision so the `outbound` adapter and the gateway-side `deliver`
 * callback can't drift.
 */
export const NO_REPLY_SENTINEL_REGEX = /^\s*\[NO_REPLY\]\s*$/u;

export function shouldSuppress(ctx: OutboundDispatchContext, payload: ReplyPayload): boolean {
  if (ctx.suppressOutbound) return true;
  const text = (payload.text ?? '').trim();
  if (!text) return true;
  if (NO_REPLY_SENTINEL_REGEX.test(text)) return true;
  return false;
}
