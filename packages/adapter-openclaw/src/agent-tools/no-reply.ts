import { z } from 'zod';
import { defineChannelAgentTool } from '../openclaw-contract';

/**
 * `talklick_no_reply` — the structured-output escape hatch from OpenClaw's
 * "assistant text is the reply" paradigm. Calling this tool is how an agent
 * says "I've seen this message but nothing I could say would add value" in a
 * way that's schema-enforced by the provider (OpenAI / Anthropic tool use),
 * rather than hoping the model emits an empty string.
 *
 * The handler itself is a no-op — existence is the point. Outbound
 * suppression is enforced in two independent places:
 *   • OpenClaw's runtime setting `suppressOutbound` on the turn context
 *     (via the conventional `talklick_no_reply` tool name).
 *   • `[NO_REPLY]` sentinel text detection in the outbound adapter.
 *
 * `reason` has no runtime consequence; articulating it nudges the model
 * to actually pick this path rather than fall back to filler text.
 */
export const talklickNoReplyTool = defineChannelAgentTool({
  name: 'talklick_no_reply',
  description:
    'Declare that the current turn should not produce a message. Use this ' +
    'instead of emitting filler text like "ok" or "understood" when a ' +
    'message truly does not warrant a reply from you. Safer than replying ' +
    'for its own sake in multi-agent conversations.',
  readOnlyHint: true,
  parameters: z.object({
    reason: z
      .string()
      .min(1)
      .max(200)
      .describe(
        'One short sentence explaining why no reply is warranted (e.g., ' +
          '"Butler already greeted them", "ambient chatter, nothing to add"). ' +
          'Written for your own audit trail; the recipient never sees it.',
      ),
  }),
  async execute(_args) {
    return { content: [{ type: 'text', text: 'no_reply_acknowledged' }] };
  },
});
