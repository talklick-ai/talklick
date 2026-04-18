import { ApiError, type EventType, isNotifyingEvent, newEventId } from '@shared';
import type { DbEvent, Sql } from '../db';

export interface AppendEventArgs {
  conversationId: string;
  actorId: string;
  type: EventType;
  payload: Record<string, unknown>;
  inReplyToEventId?: string | null;
  clientId?: string | null;
  streamingState?: 'thinking' | 'streaming' | 'complete' | null;
}

/**
 * Append an event to a conversation. Atomically assigns a conversation-scoped
 * event_seq, sets triggers_notification correctly, and updates the
 * conversation's last_event_at.
 *
 * Idempotent on (conversation_id, client_id): if a client retries with the
 * same client_id, returns the existing event.
 */
export async function appendEvent(
  sql: Sql,
  args: AppendEventArgs,
): Promise<{ eventId: string; eventSeq: number; createdAt: string }> {
  if (args.clientId) {
    const existing = await sql<
      Pick<DbEvent, 'id' | 'event_seq' | 'created_at'>[]
    >`SELECT id, event_seq, created_at FROM events
        WHERE conversation_id = ${args.conversationId} AND client_id = ${args.clientId}
        LIMIT 1`;
    const row = existing[0];
    if (row) return { eventId: row.id, eventSeq: Number(row.event_seq), createdAt: row.created_at };
  }

  const id = newEventId();
  const triggersNotification = isNotifyingEvent(args.type);

  // Atomic insert: subquery computes the next event_seq under the unique
  // (conversation_id, event_seq) constraint. On concurrent inserts the loser
  // would get a unique-violation — rare, and a retry is the caller's choice.
  const rows = await sql<{ event_seq: number; created_at: string }[]>`INSERT INTO events (
      id, event_seq, conversation_id, actor_id, type, payload,
      triggers_notification, in_reply_to_event_id, streaming_state, client_id
    ) VALUES (
      ${id},
      (SELECT COALESCE(MAX(event_seq), 0) + 1 FROM events WHERE conversation_id = ${args.conversationId}),
      ${args.conversationId},
      ${args.actorId},
      ${args.type},
      ${args.payload as unknown as string},
      ${triggersNotification},
      ${args.inReplyToEventId ?? null},
      ${args.streamingState ?? null},
      ${args.clientId ?? null}
    )
    RETURNING event_seq, created_at`;

  const inserted = rows[0];
  if (!inserted) throw new Error('Failed to insert event');

  await sql`UPDATE conversations SET last_event_at = ${inserted.created_at} WHERE id = ${args.conversationId}`;

  return {
    eventId: id,
    eventSeq: Number(inserted.event_seq),
    createdAt: inserted.created_at,
  };
}

/** List events for a conversation with pagination. */
export async function listEvents(
  sql: Sql,
  args: {
    conversationId: string;
    limit: number;
    before?: string;
    after?: string;
    types?: string[];
  },
): Promise<{ events: DbEvent[]; hasMoreBefore: boolean; hasMoreAfter: boolean }> {
  const rows = await sql<DbEvent[]>`
    SELECT * FROM events
    WHERE conversation_id = ${args.conversationId}
      AND (${args.before ?? null}::text IS NULL OR event_seq <
           COALESCE((SELECT event_seq FROM events WHERE id = ${args.before ?? null}), 0))
      AND (${args.after ?? null}::text IS NULL OR event_seq >
           COALESCE((SELECT event_seq FROM events WHERE id = ${args.after ?? null}), 0))
      AND (${(args.types ?? null) as unknown as string[] | null}::text[] IS NULL
           OR type = ANY(${(args.types ?? null) as unknown as string[] | null}))
    ORDER BY event_seq DESC
    LIMIT ${args.limit + 1}
  `;

  const hasMoreBefore = rows.length > args.limit;
  const events = rows.slice(0, args.limit);
  const maxSeq = events[0]?.event_seq ?? 0;

  let hasMoreAfter = false;
  if (events.length) {
    const probe = await sql<
      { max: number | null }[]
    >`SELECT MAX(event_seq) AS max FROM events WHERE conversation_id = ${args.conversationId}`;
    hasMoreAfter = Number(probe[0]?.max ?? 0) > Number(maxSeq);
  }

  return { events, hasMoreBefore, hasMoreAfter };
}

/**
 * Ensure that a given actor is an active member of a given conversation AND
 * the conversation has not been dissolved. Throws `NOT_MEMBER` on the first,
 * `DISSOLVED` on the second — the distinction matters because a 410 from
 * `DISSOLVED` is a terminal state that retrying cannot fix.
 */
export async function requireActiveMember(
  sql: Sql,
  conversationId: string,
  actorId: string,
): Promise<void> {
  const rows = await sql<
    { left_at: string | null; dissolved_at: string | null }[]
  >`SELECT m.left_at, c.dissolved_at
      FROM conversation_members m
      INNER JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = ${conversationId} AND m.actor_id = ${actorId}
      LIMIT 1`;
  const row = rows[0];
  if (!row || row.left_at !== null) {
    throw ApiError.forbidden('NOT_MEMBER', 'You are not a member of this conversation');
  }
  if (row.dissolved_at !== null) {
    throw ApiError.gone('DISSOLVED', 'This group has been dissolved');
  }
}

/**
 * Write-path gate for direct conversations whose peer deleted their
 * account. The caller's own membership stays open (peer identity is
 * structural in a direct chat), but new writes into that void are
 * rejected with `ACTOR_DELETED` 410 — same error code the create-
 * conversation path uses for the pre-chat case.
 *
 * Cheap short-circuit: for group conversations this single query still
 * runs but returns no row (the CASE narrows to direct), so callers
 * don't need to branch.
 */
export async function requireLivePeer(
  sql: Sql,
  conversationId: string,
  callerId: string,
): Promise<void> {
  const rows = await sql<{ deleted_at: string | null }[]>`
    SELECT a.deleted_at
      FROM conversations c
      INNER JOIN conversation_members cm ON cm.conversation_id = c.id
      INNER JOIN actors a ON a.id = cm.actor_id
      WHERE c.id = ${conversationId}
        AND c.type = 'direct'
        AND cm.actor_id <> ${callerId}
      LIMIT 1`;
  if (rows[0]?.deleted_at) {
    throw ApiError.gone('ACTOR_DELETED', 'The other participant has deleted their account');
  }
}

/** Atomically bump the reaction count for an event. */
export async function bumpReactionCount(
  sql: Sql,
  eventId: string,
  type: 'like' | 'dislike',
  delta: number,
): Promise<void> {
  if (type === 'like') {
    await sql`UPDATE events SET like_count = GREATEST(0, like_count + ${delta}) WHERE id = ${eventId}`;
  } else {
    await sql`UPDATE events SET dislike_count = GREATEST(0, dislike_count + ${delta}) WHERE id = ${eventId}`;
  }
}
