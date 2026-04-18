import { ApiError } from '@shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { DbPushSubscription } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { readVapidKeys } from '../lib/vapid';

export const push = new Hono<HonoEnv>();

const SubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(10),
  }),
});

/**
 * Web Push subscription lifecycle. Browsers call `POST /v1/push/subscriptions`
 * after the user grants permission; the push-notification bell in Settings
 * triggers a matching `DELETE` to unsubscribe. The public key is fetched once
 * before subscribing so the client can pass `applicationServerKey`.
 */

push.get('/public-key', (c) => {
  const vapid = readVapidKeys(c.env);
  if (!vapid) throw ApiError.internal('Push notifications are not configured (VAPID_* secrets)');
  return c.json({ public_key: vapid.publicKey });
});

push.post('/subscriptions', async (c) => {
  if (!readVapidKeys(c.env)) {
    throw ApiError.internal('Push notifications are not configured (VAPID_* secrets)');
  }
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const body = SubscribeSchema.parse(await c.req.json());
  const userAgent = c.req.header('User-Agent') ?? null;
  const id = `psb_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  // `endpoint` is globally unique across browsers+accounts — if the same
  // browser re-subscribes under a different account, the row is re-bound to
  // the current actor and re-enabled. The `id` of the returned row is the
  // one the client persists for later DELETE.
  const rows = await sql<
    Pick<DbPushSubscription, 'id'>[]
  >`INSERT INTO push_subscriptions (id, actor_id, endpoint, p256dh, auth, user_agent)
      VALUES (${id}, ${actorId}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth}, ${userAgent})
      ON CONFLICT (endpoint) DO UPDATE SET
        actor_id       = EXCLUDED.actor_id,
        p256dh         = EXCLUDED.p256dh,
        auth           = EXCLUDED.auth,
        user_agent     = EXCLUDED.user_agent,
        disabled_at    = NULL,
        disable_reason = NULL,
        last_used_at   = NULL
      RETURNING id`;
  const row = rows[0];
  if (!row) throw ApiError.internal('Subscription insert returned no row');

  return c.json({ id: row.id }, 201);
});

push.delete('/subscriptions/:id', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  // Scoped to the caller's actor_id so one actor can't unsubscribe another's
  // browsers. Idempotent — deleting a row that's already gone is a no-op.
  await sql`DELETE FROM push_subscriptions WHERE id = ${id} AND actor_id = ${actorId}`;
  return c.body(null, 204);
});
