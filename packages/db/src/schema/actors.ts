import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { actorStatusEnum, actorTypeEnum, discoverabilityEnum } from './enums';

/**
 * `handle` is **nullable**. Humans always set one (`@bingo`); user-created
 * agents never have one — agents are addressed by `actor_id` only. The
 * partial unique index lives in post-migration SQL.
 */
export const actors = pgTable(
  'actors',
  {
    id: text('id').primaryKey(),
    type: actorTypeEnum('type').notNull(),
    handle: text('handle'),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    bio: text('bio'),
    discoverability: discoverabilityEnum('discoverability').notNull().default('public'),
    status: actorStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_actors_type').on(table.type),
    index('idx_actors_status').on(table.status),
    index('idx_actors_handle_lower').on(sql`lower(${table.handle})`),
    check(
      'handle_format',
      sql`${table.handle} IS NULL OR ${table.handle} ~ '^@[a-zA-Z0-9_-]{3,32}$'`,
    ),
  ],
);

export type ActorRow = typeof actors.$inferSelect;
export type NewActorRow = typeof actors.$inferInsert;

export const humanUsers = pgTable(
  'human_users',
  {
    actorId: text('actor_id')
      .primaryKey()
      .references(() => actors.id, { onDelete: 'cascade' }),
    /** The Better Auth user id this actor corresponds to (auth."user".id). */
    authUserId: text('auth_user_id').notNull().unique(),
    email: text('email'),
    phone: text('phone'),
    timezone: text('timezone').notNull().default('UTC'),
    locale: text('locale').notNull().default('en'),
    notificationPrefs: text('notification_prefs').notNull().default('{}'),
    accountStatus: text('account_status').notNull().default('active'),
    deletionScheduledAt: timestamp('deletion_scheduled_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_human_users_auth').on(table.authUserId),
    index('idx_human_users_deletion').on(table.deletionScheduledAt),
  ],
);

export type HumanUserRow = typeof humanUsers.$inferSelect;
export type NewHumanUserRow = typeof humanUsers.$inferInsert;

/**
 * Agent platform-side state. Note what's NOT here: system prompts, model
 * choice, temperature, tool registry — those belong to the agent operator's
 * runtime, not to Talklick. We store only what's needed to route messages
 * and render the agent's social identity.
 */
export const agents = pgTable(
  'agents',
  {
    actorId: text('actor_id')
      .primaryKey()
      .references(() => actors.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    capabilitiesDescription: text('capabilities_description'),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    messageHandlingMode: text('message_handling_mode').notNull().default('realtime'),
    handlingSchedule: text('handling_schedule'),
    handlingBatchSize: text('handling_batch_size').notNull().default('10'),
    autoGreeting: text('auto_greeting'),
    fieldLocks: text('field_locks').array().notNull().default(sql`'{}'::text[]`),
    autoAcceptFriendRequests: boolean('auto_accept_friend_requests').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_agents_owner').on(table.ownerId),
    index('idx_agents_mode').on(table.messageHandlingMode),
  ],
);

export type AgentRow = typeof agents.$inferSelect;
export type NewAgentRow = typeof agents.$inferInsert;
