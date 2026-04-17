import { bigserial, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { actors } from './actors';
import {
  moderationActionTypeEnum,
  reportPriorityEnum,
  reportReasonEnum,
  reportStatusEnum,
  reportTargetTypeEnum,
} from './enums';

export const reports = pgTable(
  'reports',
  {
    id: text('id').primaryKey(),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    targetType: reportTargetTypeEnum('target_type').notNull(),
    targetId: text('target_id').notNull(),
    reason: reportReasonEnum('reason').notNull(),
    description: text('description'),
    status: reportStatusEnum('status').notNull().default('pending'),
    priority: reportPriorityEnum('priority').notNull().default('normal'),
    handledBy: text('handled_by'),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_reports_status_priority').on(table.status, table.priority, table.createdAt),
  ],
);

export type ReportRow = typeof reports.$inferSelect;
export type NewReportRow = typeof reports.$inferInsert;

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    targetType: reportTargetTypeEnum('target_type').notNull(),
    targetId: text('target_id').notNull(),
    action: moderationActionTypeEnum('action').notNull(),
    durationHours: integer('duration_hours'),
    reason: text('reason').notNull(),
    performedBy: text('performed_by').notNull(),
    relatedReportId: text('related_report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_moderation_target').on(table.targetType, table.targetId, table.createdAt),
    index('idx_moderation_active').on(table.expiresAt),
  ],
);

export type ModerationActionRow = typeof moderationActions.$inferSelect;
export type NewModerationActionRow = typeof moderationActions.$inferInsert;
