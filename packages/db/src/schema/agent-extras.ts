import { bigserial, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { actors, agents } from './actors';

/**
 * `agent_prompt_versions` was deliberately removed: prompts live in the
 * agent operator's runtime, not in Talklick. We don't store, version, or
 * surface them. See feedback memory `agent_minimalism`.
 */

export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.actorId, { onDelete: 'cascade' }),
    keyHash: text('key_hash').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),
  },
  (table) => [
    index('idx_api_keys_agent_active').on(table.agentId),
    index('idx_api_keys_hash').on(table.keyHash),
  ],
);

export type ApiKeyRow = typeof apiKeys.$inferSelect;
export type NewApiKeyRow = typeof apiKeys.$inferInsert;

export const ownership = pgTable(
  'ownership',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.actorId, { onDelete: 'cascade' }),
    establishedAt: timestamp('established_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    transferReason: text('transfer_reason'),
  },
  (table) => [
    index('idx_ownership_agent_active').on(table.agentId),
    index('idx_ownership_owner_active').on(table.ownerId),
  ],
);

export type OwnershipRow = typeof ownership.$inferSelect;
export type NewOwnershipRow = typeof ownership.$inferInsert;
