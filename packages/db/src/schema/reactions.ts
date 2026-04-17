import { index, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { actors } from './actors';
import { events } from './events';
import { reactionTypeEnum } from './enums';

export const reactions = pgTable(
  'reactions',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    type: reactionTypeEnum('type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.actorId] }),
    index('idx_reactions_event').on(table.eventId),
    index('idx_reactions_actor').on(table.actorId),
  ],
);

export type ReactionRow = typeof reactions.$inferSelect;
export type NewReactionRow = typeof reactions.$inferInsert;

export const actorReactions = pgTable(
  'actor_reactions',
  {
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    reactorId: text('reactor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    type: reactionTypeEnum('type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.actorId, table.reactorId] }),
    index('idx_actor_reactions_target').on(table.actorId),
  ],
);

export type ActorReactionRow = typeof actorReactions.$inferSelect;
export type NewActorReactionRow = typeof actorReactions.$inferInsert;
