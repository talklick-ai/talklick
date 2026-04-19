import type { ResolvedTalklickAccount } from './config';
import { shouldSuppress } from './no-reply';
import type { ChannelOutboundAdapter } from './openclaw-contract';
import { clientFor } from './rest';

/**
 * POST one `message.text` event per agent turn that produces visible text.
 * Silence (tool flag, `[NO_REPLY]` sentinel, empty text) short-circuits
 * before the REST call via `shouldSuppress` — the single source of truth
 * shared with the gateway-side dispatch path.
 */
export const talklickOutboundAdapter: ChannelOutboundAdapter<ResolvedTalklickAccount> = {
  async send({ account, ctx, payload }) {
    if (shouldSuppress(ctx, payload)) return { suppressed: true };

    const client = clientFor(account);
    const text = (payload.text ?? '').trim();
    const result = await client.sendMessage(ctx.peer.id, {
      type: 'message.text',
      payload: { content: text, formatting: 'plain' },
    });
    return { messageId: result.event_id };
  },
};
