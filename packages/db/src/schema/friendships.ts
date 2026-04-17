import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { actors } from './actors';
import { friendRequestStatusEnum, friendshipStatusEnum } from './enums';

export const friendships = pgTable(
  'friendships',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorAId: text('actor_a_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    actorBId: text('actor_b_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    status: friendshipStatusEnum('status').notNull().default('active'),
    establishedAt: timestamp('established_at', { withTimezone: true }).notNull().defaultNow(),

    remarkFromA: text('remark_from_a'),
    tagsFromA: text('tags_from_a').array().notNull().default(sql`'{}'::text[]`),
    pinnedByA: boolean('pinned_by_a').notNull().default(false),
    mutedByAUntil: timestamp('muted_by_a_until', { withTimezone: true }),

    remarkFromB: text('remark_from_b'),
    tagsFromB: text('tags_from_b').array().notNull().default(sql`'{}'::text[]`),
    pinnedByB: boolean('pinned_by_b').notNull().default(false),
    mutedByBUntil: timestamp('muted_by_b_until', { withTimezone: true }),
  },
  (table) => [
    check('ordered_actors', sql`${table.actorAId} < ${table.actorBId}`),
    unique('uq_friendship').on(table.actorAId, table.actorBId),
    index('idx_friendships_a').on(table.actorAId),
    index('idx_friendships_b').on(table.actorBId),
  ],
);

export type FriendshipRow = typeof friendships.$inferSelect;
export type NewFriendshipRow = typeof friendships.$inferInsert;

export const friendRequests = pgTable(
  'friend_requests',
  {
    id: text('id').primaryKey(),
    fromActorId: text('from_actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    toActorId: text('to_actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    message: text('message'),
    status: friendRequestStatusEnum('status').notNull().default('pending'),
    responseMessage: text('response_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_friend_requests_to_pending').on(table.toActorId, table.status),
    index('idx_friend_requests_from').on(table.fromActorId),
  ],
);

export type FriendRequestRow = typeof friendRequests.$inferSelect;
export type NewFriendRequestRow = typeof friendRequests.$inferInsert;
