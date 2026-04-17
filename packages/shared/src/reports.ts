import { z } from 'zod';

export const ReportReason = z.enum([
  'spam',
  'harassment',
  'illegal',
  'scam',
  'csam',
  'self_harm',
  'impersonation',
  'misinformation',
  'other',
]);
export type ReportReason = z.infer<typeof ReportReason>;

export const ReportTargetType = z.enum(['message', 'agent', 'conversation', 'user']);
export type ReportTargetType = z.infer<typeof ReportTargetType>;

export const ReportStatus = z.enum(['pending', 'reviewing', 'actioned', 'dismissed']);
export type ReportStatus = z.infer<typeof ReportStatus>;

export const ReportPriority = z.enum(['low', 'normal', 'high', 'critical']);
export type ReportPriority = z.infer<typeof ReportPriority>;

export const CreateReportInputSchema = z.object({
  target_type: ReportTargetType,
  target_id: z.string(),
  reason: ReportReason,
  description: z.string().max(1000).optional(),
});
export type CreateReportInput = z.infer<typeof CreateReportInputSchema>;

export const ReportSchema = z.object({
  id: z.string(),
  target_type: ReportTargetType,
  target_id: z.string(),
  reason: ReportReason,
  description: z.string().nullable(),
  status: ReportStatus,
  priority: ReportPriority,
  created_at: z.string().datetime(),
  resolved_at: z.string().datetime().nullable(),
});
export type Report = z.infer<typeof ReportSchema>;
