import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { actors } from './actors';
import { conversations } from './conversations';
import { streamingStateEnum } from './enums';

export const events = pgTable(
  'events',
  {
    id: text('id').primaryKey(),
    eventSeq: bigint('event_seq', { mode: 'number' }).notNull(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
    triggersNotification: boolean('triggers_notification').notNull().default(false),
    inReplyToEventId: text('in_reply_to_event_id'),

    streamingState: streamingStateEnum('streaming_state'),
    partialContent: text('partial_content'),

    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    withdrawnBy: text('withdrawn_by').references(() => actors.id, { onDelete: 'set null' }),

    moderationDeletedAt: timestamp('moderation_deleted_at', { withTimezone: true }),

    likeCount: integer('like_count').notNull().default(0),
    dislikeCount: integer('dislike_count').notNull().default(0),

    clientId: text('client_id'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_conversation_seq').on(table.conversationId, table.eventSeq),
    unique('uq_conversation_client_id').on(table.conversationId, table.clientId),
    index('idx_events_conversation').on(table.conversationId, table.eventSeq),
    index('idx_events_actor').on(table.actorId, table.createdAt),
    index('idx_events_type').on(table.type),
  ],
);

export type EventRow = typeof events.$inferSelect;
export type NewEventRow = typeof events.$inferInsert;
