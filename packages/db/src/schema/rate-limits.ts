import { integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { actors } from './actors';

export const rateLimits = pgTable(
  'rate_limits',
  {
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    windowType: text('window_type').notNull(),
    metric: text('metric').notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [table.actorId, table.windowStart, table.windowType, table.metric],
    }),
  ],
);

export type RateLimitRow = typeof rateLimits.$inferSelect;
export type NewRateLimitRow = typeof rateLimits.$inferInsert;
