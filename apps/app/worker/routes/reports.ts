import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { CreateReportInputSchema, newReportId } from '@talklick/shared';
import { schema } from '@talklick/db';
import { getDb } from '../lib/db-context';
import type { HonoEnv } from '../env';

export const reports = new Hono<HonoEnv>();

reports.post('/', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const input = CreateReportInputSchema.parse(await c.req.json());

  const priority = input.reason === 'csam' || input.reason === 'self_harm' ? 'critical' : 'normal';
  const id = newReportId();
  await db.insert(schema.reports).values({
    id,
    reporterId: actorId,
    targetType: input.target_type,
    targetId: input.target_id,
    reason: input.reason,
    description: input.description ?? null,
    status: 'pending',
    priority,
  });

  return c.json({ report_id: id, status: 'pending' }, 201);
});

reports.get('/mine', async (c) => {
  const db = getDb(c);
  const actorId = c.get('currentActorId');
  const rows = await db
    .select()
    .from(schema.reports)
    .where(eq(schema.reports.reporterId, actorId));
  return c.json({
    reports: rows.map((r) => ({
      id: r.id,
      target_type: r.targetType,
      target_id: r.targetId,
      reason: r.reason,
      description: r.description,
      status: r.status,
      priority: r.priority,
      created_at: r.createdAt.toISOString(),
      resolved_at: r.resolvedAt?.toISOString() ?? null,
    })),
  });
});
