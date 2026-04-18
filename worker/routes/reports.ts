import { CreateReportInputSchema, newReportId } from '@shared';
import { Hono } from 'hono';
import type { DbReport } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';

export const reports = new Hono<HonoEnv>();

reports.post('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const input = CreateReportInputSchema.parse(await c.req.json());

  const priority = input.reason === 'csam' || input.reason === 'self_harm' ? 'critical' : 'normal';
  const id = newReportId();
  await sql`INSERT INTO reports (
    id, reporter_id, target_type, target_id, reason, description, status, priority
  ) VALUES (
    ${id}, ${actorId}, ${input.target_type}, ${input.target_id},
    ${input.reason}, ${input.description ?? null}, 'pending', ${priority}
  )`;

  return c.json({ report_id: id, status: 'pending' }, 201);
});

reports.get('/mine', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const rows = await sql<DbReport[]>`SELECT * FROM reports WHERE reporter_id = ${actorId}`;
  return c.json({
    reports: rows.map((r) => ({
      id: r.id,
      target_type: r.target_type,
      target_id: r.target_id,
      reason: r.reason,
      description: r.description,
      status: r.status,
      priority: r.priority,
      created_at: r.created_at,
      resolved_at: r.resolved_at,
    })),
  });
});
