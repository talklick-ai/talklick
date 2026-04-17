import {
  bigint,
  bigserial,
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { actors } from './actors';
import { conversationTypeEnum, memberRoleEnum } from './enums';

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    type: conversationTypeEnum('type').notNull(),
    groupName: text('group_name'),
    groupAvatarUrl: text('group_avatar_url'),
    groupDescription: text('group_description'),
    groupAnnouncement: text('group_announcement'),
    isDiscoverable: boolean('is_discoverable').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: text('created_by')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }).notNull().defaultNow(),
    dissolvedAt: timestamp('dissolved_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_conversations_last_event').on(table.lastEventAt),
    index('idx_conversations_type').on(table.type),
  ],
);

export type ConversationRow = typeof conversations.$inferSelect;
export type NewConversationRow = typeof conversations.$inferInsert;

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    role: memberRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    mutedUntil: timestamp('muted_until', { withTimezone: true }),
    pinned: boolean('pinned').notNull().default(false),
    hiddenFromList: boolean('hidden_from_list').notNull().default(false),
    lastReadEventId: bigint('last_read_event_id', { mode: 'number' }),
    remark: text('remark'),
    groupNickname: text('group_nickname'),
  },
  (table) => [
    unique('uq_member').on(table.conversationId, table.actorId),
    index('idx_members_actor_active').on(table.actorId),
    index('idx_members_conversation').on(table.conversationId),
  ],
);

export type ConversationMemberRow = typeof conversationMembers.$inferSelect;
export type NewConversationMemberRow = typeof conversationMembers.$inferInsert;
