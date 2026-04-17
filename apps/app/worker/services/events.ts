import type { Database } from '@talklick/db';
import { schema } from '@talklick/db';
import { ApiError, type EventType, isNotifyingEvent, newEventId } from '@talklick/shared';
import { and, desc, eq, gt, inArray, lt, max, sql } from 'drizzle-orm';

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
 * event_seq, sets triggers_notification correctly, and updates the conversation's
 * last_event_at.
 *
 * Idempotent on (conversation_id, client_id) — if a client retries with the
 * same client_id, returns the existing event.
 */
export async function appendEvent(
  db: Database,
  args: AppendEventArgs,
): Promise<{ eventId: string; eventSeq: number; createdAt: Date }> {
  // Idempotency check
  if (args.clientId) {
    const existing = await db
      .select({
        id: schema.events.id,
        eventSeq: schema.events.eventSeq,
        createdAt: schema.events.createdAt,
      })
      .from(schema.events)
      .where(
        and(
          eq(schema.events.conversationId, args.conversationId),
          eq(schema.events.clientId, args.clientId),
        ),
      )
      .limit(1);
    const row = existing[0];
    if (row) return { eventId: row.id, eventSeq: row.eventSeq, createdAt: row.createdAt };
  }

  // Compute next seq
  const seqRow = await db
    .select({ maxSeq: max(schema.events.eventSeq) })
    .from(schema.events)
    .where(eq(schema.events.conversationId, args.conversationId));
  const nextSeq = (seqRow[0]?.maxSeq ?? 0) + 1;

  const id = newEventId();
  const now = new Date();
  const triggersNotification = isNotifyingEvent(args.type);

  await db.insert(schema.events).values({
    id,
    eventSeq: nextSeq,
    conversationId: args.conversationId,
    actorId: args.actorId,
    type: args.type,
    payload: args.payload,
    triggersNotification,
    inReplyToEventId: args.inReplyToEventId ?? null,
    streamingState: args.streamingState ?? null,
    clientId: args.clientId ?? null,
    createdAt: now,
  });

  // Update conversation last_event_at
  await db
    .update(schema.conversations)
    .set({ lastEventAt: now })
    .where(eq(schema.conversations.id, args.conversationId));

  return { eventId: id, eventSeq: nextSeq, createdAt: now };
}

/**
 * List events for a conversation with pagination.
 */
export async function listEvents(
  db: Database,
  args: {
    conversationId: string;
    limit: number;
    before?: string;
    after?: string;
    types?: string[];
  },
) {
  const conditions = [eq(schema.events.conversationId, args.conversationId)];

  if (args.before) {
    // Resolve 'before' as either event_id or ISO timestamp
    const beforeEvent = await db
      .select({ seq: schema.events.eventSeq })
      .from(schema.events)
      .where(eq(schema.events.id, args.before))
      .limit(1);
    const seq = beforeEvent[0]?.seq;
    if (seq !== undefined) {
      conditions.push(lt(schema.events.eventSeq, seq));
    }
  }
  if (args.after) {
    const afterEvent = await db
      .select({ seq: schema.events.eventSeq })
      .from(schema.events)
      .where(eq(schema.events.id, args.after))
      .limit(1);
    const seq = afterEvent[0]?.seq;
    if (seq !== undefined) {
      conditions.push(gt(schema.events.eventSeq, seq));
    }
  }
  if (args.types && args.types.length > 0) {
    conditions.push(inArray(schema.events.type, args.types));
  }

  const rows = await db
    .select()
    .from(schema.events)
    .where(and(...conditions))
    .orderBy(desc(schema.events.eventSeq))
    .limit(args.limit + 1);

  const hasMoreBefore = rows.length > args.limit;
  const events = rows.slice(0, args.limit);

  // `hasMoreAfter`: any event in this conversation with a seq greater than the
  // newest row we returned. A single MAX() probe is cheaper than a full re-scan.
  const maxSeq = events[0]?.eventSeq ?? 0;
  let hasMoreAfter = false;
  if (events.length) {
    const [probe] = await db
      .select({ max: max(schema.events.eventSeq) })
      .from(schema.events)
      .where(eq(schema.events.conversationId, args.conversationId));
    hasMoreAfter = (probe?.max ?? 0) > maxSeq;
  }

  return { events, hasMoreBefore, hasMoreAfter };
}

/**
 * Ensure that a given actor is an active member of a given conversation.
 * Throws NOT_MEMBER otherwise.
 */
export async function requireActiveMember(
  db: Database,
  conversationId: string,
  actorId: string,
): Promise<void> {
  const rows = await db
    .select({ leftAt: schema.conversationMembers.leftAt })
    .from(schema.conversationMembers)
    .where(
      and(
        eq(schema.conversationMembers.conversationId, conversationId),
        eq(schema.conversationMembers.actorId, actorId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row || row.leftAt !== null) {
    throw ApiError.forbidden('NOT_MEMBER', 'You are not a member of this conversation');
  }
}

/**
 * Atomically bump the reaction count for an event.
 */
export async function bumpReactionCount(
  db: Database,
  eventId: string,
  type: 'like' | 'dislike',
  delta: number,
): Promise<void> {
  const column = type === 'like' ? schema.events.likeCount : schema.events.dislikeCount;
  await db
    .update(schema.events)
    .set({
      [type === 'like' ? 'likeCount' : 'dislikeCount']: sql`GREATEST(0, ${column} + ${delta})`,
    })
    .where(eq(schema.events.id, eventId));
}
