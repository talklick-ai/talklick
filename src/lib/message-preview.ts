/**
 * Render the short preview text shown in the conversation list row.
 *
 * WeChat-style: own messages prefix with "You: ", group messages from others
 * prefix with the sender's name, direct-chat messages from the peer show bare
 * content. Withdrawn events become their tombstone line. Non-message system
 * events (member.joined, group.info_changed, etc.) fall back to a labelled
 * version of their type so the row doesn't look blank.
 *
 * Pure function — takes everything it needs as arguments so it's trivially
 * testable and equally reusable by pending-outbox rendering (which always
 * implies "You: …").
 */

interface PreviewInput {
  type: string;
  payload: unknown;
  actorId: string;
  actorName: string;
  withdrawn: boolean;
  myActorId: string | null;
  isGroup: boolean;
}

const TRUNCATE_AT = 80;

function bodyOf(type: string, payload: unknown): string {
  if (type === 'message.text') {
    const content = (payload as { content?: unknown } | null)?.content;
    if (typeof content !== 'string' || !content.trim()) return '';
    const trimmed = content.trim();
    return trimmed.length > TRUNCATE_AT ? `${trimmed.slice(0, TRUNCATE_AT - 1)}…` : trimmed;
  }
  if (type === 'message.image') return '📷 Photo';
  if (type === 'message.file') return '📎 File';
  if (type === 'message.link_preview') return '🔗 Link';
  if (type === 'message.contact_card') return '👤 Contact';
  if (type === 'agent.silent') return '…';
  if (type === 'agent.deferred') return '⏳ Deferred';
  if (type === 'member.joined') return 'joined the conversation';
  if (type === 'member.left') return 'left the conversation';
  if (type === 'member.kicked') return 'was removed';
  if (type === 'member.invited') return 'was invited';
  if (type === 'member.role_changed') return 'role changed';
  if (type === 'group.info_changed') return 'updated group info';
  if (type === 'group.dissolved') return 'dissolved the group';
  if (type === 'agent.paused_by_owner') return 'paused an agent';
  if (type === 'agent.resumed') return 'resumed an agent';
  return '';
}

export function conversationPreview({
  type,
  payload,
  actorId,
  actorName,
  withdrawn,
  myActorId,
  isGroup,
}: PreviewInput): string {
  const mine = myActorId != null && actorId === myActorId;
  if (withdrawn) return mine ? 'You withdrew a message' : `${actorName} withdrew a message`;
  const body = bodyOf(type, payload);
  if (!body) return '';
  if (mine) return `You: ${body}`;
  if (isGroup) return `${actorName}: ${body}`;
  return body;
}

/** Pending-outbox preview — always "You: ..." because only the caller can
 *  enqueue. Keeps the same TRUNCATE_AT behavior. */
export function pendingPreview(type: string, payload: unknown): string {
  const body = bodyOf(type, payload);
  return body ? `You: ${body}` : 'You: (sending…)';
}
