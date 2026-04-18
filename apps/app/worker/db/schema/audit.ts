import { sql } from 'drizzle-orm';
import { bigserial, index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { actors } from './actors';
import { conversations } from './conversations';
import { events } from './events';

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => actors.id, { onDelete: 'set null' }),
    actionType: text('action_type').notNull(),
    details: jsonb('details').notNull().default(sql`'{}'::jsonb`),
    conversationId: text('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    eventId: text('event_id').references(() => events.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_owner_time').on(table.ownerId, table.createdAt),
    index('idx_audit_agent_time').on(table.agentId, table.createdAt),
    index('idx_audit_action').on(table.actionType),
  ],
);

export type AuditLogRow = typeof auditLog.$inferSelect;
export type NewAuditLogRow = typeof auditLog.$inferInsert;
