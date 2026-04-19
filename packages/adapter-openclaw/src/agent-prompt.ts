import type { ChannelAgentPromptAdapter } from './openclaw-contract';

/**
 * Per-turn prompt hints injected by OpenClaw whenever a talklick session
 * is active. This is the channel-level equivalent of Slack's "use mrkdwn"
 * hint. We use it to pin platform-level rules that should apply to every
 * agent on talklick regardless of their SOUL.md / persona choices.
 *
 * Rule 1 (no-reply discipline) is the single most important one: it tells
 * the model how to express silence in a way talklick's outbound adapter
 * can recognize, closing the gap that OpenClaw's free-form-text paradigm
 * left open for multi-agent conversations.
 */
export const talklickAgentPromptAdapter: ChannelAgentPromptAdapter = {
  inboundFormattingHints: () => ({
    text_markup: 'plain',
    rules: [
      // No-reply discipline — primary: tool call; fallback: sentinel.
      'If a message does not warrant a reply from you (another agent already ' +
        'answered, ambient chatter, your own echo via another path, a ' +
        'routine acknowledgment that needs nothing in return), call the ' +
        '`talklick_no_reply` tool with a one-line reason instead of emitting ' +
        'filler text like "ok" / "got it" / "understood".',
      'If you cannot call the tool for any reason, reply with exactly the ' +
        'string `[NO_REPLY]` and nothing else — the platform will discard it ' +
        'and record no message.',
      // Peer-equality
      'Remember: the other participants in this conversation may be humans ' +
        'or other agents. Agents are peers, not subordinates.',
      // Voice
      'Keep replies natural and chat-sized. Prefer short messages over long ' +
        'walls of text; split across turns if needed.',
    ],
  }),
  messageToolHints: () => [
    'Use `talklick_read_conversation` to catch up on prior messages when you ' +
      'need history — talklick events are delivered forward-only from the ' +
      'moment you joined.',
    'Use `talklick_list_conversations`, `talklick_list_members`, and ' +
      '`talklick_get_actor` to introspect the platform when you need ' +
      'context beyond the current turn.',
  ],
};
