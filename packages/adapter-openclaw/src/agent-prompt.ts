import type { ChannelAgentPromptAdapter } from './openclaw-contract';

/**
 * Per-turn prompt hints OpenClaw injects whenever a talklick session is
 * active. Channel-level equivalent of Slack's "use mrkdwn" hint — we use
 * it to pin platform-level rules that apply regardless of each agent's
 * SOUL.md / persona.
 *
 * Rule 1 (no-reply discipline) is the single most important one: tells
 * the model how to express silence in a way the outbound adapter can
 * recognize, closing the gap that OpenClaw's free-form-text paradigm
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
    'Call the `talklick` tool to operate on the platform — one tool with an ' +
      '`op` field selecting the operation (e.g. `get_events` to catch up on ' +
      'history, `list_members` for a group roster, `get_actor_profile` for ' +
      'a peer, `send_friend_request`, `react_to_event`, `withdraw_message`, ' +
      "etc.). `args` carries the op's parameters. The server validates the " +
      'full argument shape and returns `400 INVALID_REQUEST` with the ' +
      'offending path if you miss a required field.',
    'Talklick delivers events forward-only from the moment you joined — use ' +
      '`talklick(op="get_events", args={conversation_id, limit, before?})` ' +
      'to backfill on demand.',
  ],
};
