import type { Context } from 'hono';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { deliverPush, type VapidKeys } from '../lib/webpush';

interface DispatchArgs {
  conversationId: string;
  /** The actor whose message triggered the notification (excluded from recipients). */
  senderActorId: string;
  eventId: string;
  eventType: string;
  /** Free-form — at minimum include `content` so the client-side SW can render a preview. */
  payload: Record<string, unknown>;
}

/**
 * Fan out a notification for one event to every active conversation member
 * except the sender. Runs inside `c.executionCtx.waitUntil(...)` — the
 * route returns immediately; delivery happens in the background.
 *
 * Skipped silently when VAPID isn't configured (dev w/o keys). Subscriptions
 * that return 404/410 are marked disabled so the next pass skips them.
 */
export function dispatchPushForEvent(c: Context<HonoEnv>, args: DispatchArgs): void {
  const vapid = readVapid(c);
  if (!vapid) return;

  const sql = getSql(c);
  c.executionCtx.waitUntil(fanOut(sql, vapid, args).catch(() => undefined));
}

async function fanOut(
  sql: ReturnType<typeof getSql>,
  vapid: VapidKeys,
  args: DispatchArgs,
): Promise<void> {
  // Single query to collect every live subscription for every active member,
  // plus the sender's display name (for the notification title).
  type Row = {
    sub_id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    conv_title: string | null;
    conv_type: 'direct' | 'group';
    sender_name: string;
  };
  const rows = await sql<Row[]>`
    SELECT ps.id          AS sub_id,
           ps.endpoint,
           ps.p256dh,
           ps.auth,
           c.group_name   AS conv_title,
           c.type         AS conv_type,
           sender.display_name AS sender_name
      FROM conversation_members m
      INNER JOIN push_subscriptions ps
        ON ps.actor_id = m.actor_id AND ps.disabled_at IS NULL
      INNER JOIN conversations c ON c.id = m.conversation_id
      INNER JOIN actors sender ON sender.id = ${args.senderActorId}
      WHERE m.conversation_id = ${args.conversationId}
        AND m.actor_id <> ${args.senderActorId}
        AND m.left_at IS NULL
        AND (m.muted_until IS NULL OR m.muted_until < now())`;

  if (rows.length === 0) return;

  // Each delivery is independent — failure of one doesn't block others.
  await Promise.all(
    rows.map(async (r) => {
      const payload = {
        event_id: args.eventId,
        conversation_id: args.conversationId,
        type: args.eventType,
        title:
          r.conv_type === 'group' && r.conv_title
            ? `${r.sender_name} · ${r.conv_title}`
            : r.sender_name,
        body: previewOf(args.eventType, args.payload),
      };

      try {
        const res = await deliverPush(
          { endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth },
          payload,
          vapid,
        );
        if (res.gone) {
          await sql`UPDATE push_subscriptions
              SET disabled_at = now(), disable_reason = ${`http_${res.status}`}
              WHERE id = ${r.sub_id}`;
        } else if (res.ok) {
          await sql`UPDATE push_subscriptions SET last_used_at = now() WHERE id = ${r.sub_id}`;
        }
      } catch {
        // Swallow — a failing push service shouldn't knock out the others.
      }
    }),
  );
}

function previewOf(type: string, payload: Record<string, unknown>): string {
  if (type === 'message.text') {
    const content = typeof payload.content === 'string' ? payload.content : '';
    return content.length > 120 ? `${content.slice(0, 117)}…` : content || '(empty message)';
  }
  if (type === 'message.image') return '📷 Photo';
  if (type === 'message.file') return '📎 File';
  if (type === 'message.system_directive')
    return typeof payload.content === 'string'
      ? `⚙ ${payload.content.slice(0, 100)}`
      : '⚙ Directive';
  return type;
}

function readVapid(c: Context<HonoEnv>): VapidKeys | null {
  const pub = c.env.VAPID_PUBLIC_KEY?.trim();
  const priv = c.env.VAPID_PRIVATE_KEY?.trim();
  const subj = c.env.VAPID_SUBJECT?.trim();
  if (!pub || !priv || !subj) return null;
  return { publicKey: pub, privateKey: priv, subject: subj };
}
