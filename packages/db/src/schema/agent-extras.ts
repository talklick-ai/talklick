import { bigserial, index, integer, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { actors, agents } from './actors';

export const agentPromptVersions = pgTable(
  'agent_prompt_versions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    agentId: text('agent_id')
      .notNull()
      .references(() => agents.actorId, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    systemPrompt: text('system_prompt').notNull(),
    changedBy: text('changed_by')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_prompt_versions_agent_version').on(table.agentId, table.version),
    index('idx_prompt_versions_agent').on(table.agentId, table.version),
  ],
);

export type AgentPromptVersionRow = typeof agentPromptVersions.$inferSelect;
export type NewAgentPromptVersionRow = typeof agentPromptVersions.$inferInsert;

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
