import type { ResolvedTalklickAccount } from './config';
import type { ChannelOutboundAdapter } from './openclaw-contract';
import { clientFor } from './rest';

const NO_REPLY_SENTINEL = /^\s*\[NO_REPLY\]\s*$/u;

/**
 * Emits one REST `POST /v1/conversations/:id/messages` per agent turn that
 * produced visible text. Two silence paths short-circuit before the REST
 * call:
 *
 *   - `ctx.suppressOutbound === true` — the turn invoked the
 *     `talklick_no_reply` tool, which sets this flag on the outbound
 *     context. Structured, provider-enforced.
 *
 *   - The payload text is exactly `[NO_REPLY]` (with whitespace tolerance) —
 *     the string-sentinel fallback for weak models that don't reliably pick
 *     the tool path. Keeps the same semantic: no DB row is ever written.
 *
 * Both paths return `{ suppressed: true }` so the caller knows the turn
 * completed without emitting a user-visible message.
 */
export const talklickOutboundAdapter: ChannelOutboundAdapter<ResolvedTalklickAccount> = {
  async send({ account, ctx, payload }) {
    if (ctx.suppressOutbound) return { suppressed: true };

    const text = (payload.text ?? '').trim();
    if (!text || NO_REPLY_SENTINEL.test(text)) return { suppressed: true };

    const client = clientFor(account);
    const result = await client.sendMessage(ctx.peer.id, {
      type: 'message.text',
      payload: { content: text, formatting: 'plain' },
    });
    return { messageId: result.event_id };
  },
};
