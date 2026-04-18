import {
  ApiError,
  CreateConversationInputSchema,
  newConversationId,
  UpdateMySettingsInputSchema,
} from '@shared';
import { Hono } from 'hono';
import type { DbConversation, DbConversationMember, DbFriendship, Sql } from '../db';
import type { HonoEnv } from '../env';
import { getSql } from '../lib/db-context';
import { appendEvent, requireActiveMember } from '../services/events';

export const conversations = new Hono<HonoEnv>();

/**
 * List the current actor's conversations, most recently active first.
 *
 *   ?limit   — page size, max 200 (default 50)
 *   ?cursor  — ISO timestamp from the previous page's `next_cursor`
 *
 * Each row carries its per-actor `unread_count`, computed as the number of
 * foreign (actor_id ≠ me) non-withdrawn events with seq greater than this
 * member's last_read_event_id.
 */
conversations.get('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50), 1), 200);
  const cursor = c.req.query('cursor') ?? null;
  if (cursor && Number.isNaN(new Date(cursor).getTime())) {
    throw ApiError.badRequest('cursor must be an ISO timestamp');
  }

  type Row = DbConversation & {
    member_pinned: boolean;
    member_muted_until: string | null;
    unread: number;
  };
  const rows = await sql<Row[]>`
    SELECT c.*, m.pinned AS member_pinned, m.muted_until AS member_muted_until,
           (SELECT COUNT(*)::int FROM events ev
             WHERE ev.conversation_id = c.id
               AND ev.actor_id <> ${actorId}
               AND ev.event_seq > COALESCE(m.last_read_event_id, 0)
               AND ev.withdrawn_at IS NULL
               AND ev.moderation_deleted_at IS NULL) AS unread
      FROM conversation_members m
      INNER JOIN conversations c ON c.id = m.conversation_id
      WHERE m.actor_id = ${actorId}
        AND m.left_at IS NULL
        AND m.hidden_from_list = false
        AND (${cursor}::timestamptz IS NULL OR c.last_event_at < ${cursor}::timestamptz)
      ORDER BY c.last_event_at DESC
      LIMIT ${limit + 1}`;

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const tail = page[page.length - 1];
  const nextCursor = hasMore && tail ? tail.last_event_at : null;

  return c.json({
    conversations: page.map((r) => ({
      ...toConversationJson(r),
      pinned: r.member_pinned,
      muted_until: r.member_muted_until,
      unread_count: Number(r.unread),
    })),
    next_cursor: nextCursor,
  });
});

conversations.post('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const input = CreateConversationInputSchema.parse(await c.req.json());

  if (input.type === 'direct') {
    // Require friendship
    const [smaller, larger] =
      actorId < input.participant_actor_id
        ? [actorId, input.participant_actor_id]
        : [input.participant_actor_id, actorId];
    const fr = await sql<
      Pick<DbFriendship, 'status'>[]
    >`SELECT status FROM friendships WHERE actor_a_id = ${smaller} AND actor_b_id = ${larger} LIMIT 1`;
    if (fr[0]?.status !== 'active') {
      throw ApiError.forbidden('NOT_FRIENDS', 'Must be friends to start a direct conversation');
    }

    // Reuse existing direct conversation if one exists — single query with
    // EXISTS checks scoped to "both actors as active members, two members total".
    const existing = await sql<DbConversation[]>`SELECT c.* FROM conversations c
        WHERE c.type = 'direct'
          AND EXISTS (
            SELECT 1 FROM conversation_members cm
              WHERE cm.conversation_id = c.id AND cm.actor_id = ${actorId} AND cm.left_at IS NULL
          )
          AND EXISTS (
            SELECT 1 FROM conversation_members cm
              WHERE cm.conversation_id = c.id AND cm.actor_id = ${input.participant_actor_id}
                AND cm.left_at IS NULL
          )
          AND (SELECT COUNT(*) FROM conversation_members cm
                WHERE cm.conversation_id = c.id AND cm.left_at IS NULL) = 2
        LIMIT 1`;
    if (existing[0]) return c.json(toConversationJson(existing[0]));

    const id = newConversationId();
    await sql`INSERT INTO conversations (id, type, created_by) VALUES (${id}, 'direct', ${actorId})`;
    await sql`INSERT INTO conversation_members (conversation_id, actor_id)
      VALUES (${id}, ${actorId}), (${id}, ${input.participant_actor_id})`;
    const rows = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
    if (!rows[0]) throw ApiError.internal('Conversation row disappeared after insert');
    return c.json(toConversationJson(rows[0]));
  }

  // Group
  const id = newConversationId();
  await sql`INSERT INTO conversations (id, type, group_name, group_description, is_discoverable, created_by)
    VALUES (${id}, 'group', ${input.group_name}, ${input.group_description ?? null},
            ${input.is_discoverable ?? false}, ${actorId})`;

  // Owner + initial members in one INSERT using UNNEST over two arrays.
  const otherMembers = input.initial_members.filter((m) => m !== actorId);
  await sql`INSERT INTO conversation_members (conversation_id, actor_id, role)
    SELECT ${id}, actor_id, role::member_role
      FROM UNNEST(
        ${[actorId, ...otherMembers]}::text[],
        ${['owner', ...otherMembers.map(() => 'member')]}::text[]
      ) AS t(actor_id, role)`;

  const rows = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
  if (!rows[0]) throw ApiError.internal('Conversation row disappeared after insert');
  return c.json(toConversationJson(rows[0]));
});

conversations.get('/:id', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireActiveMember(sql, id, actorId);

  const convs = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
  const conv = convs[0];
  if (!conv) throw ApiError.notFound('conversation');

  type MemberRow = Pick<
    DbConversationMember,
    'actor_id' | 'role' | 'joined_at' | 'left_at' | 'group_nickname'
  > & {
    handle: string | null;
    display_name: string;
    avatar_url: string | null;
    type: 'human' | 'agent';
  };
  const members = await sql<MemberRow[]>`
    SELECT m.actor_id, m.role, m.joined_at, m.left_at, m.group_nickname,
           a.handle, a.display_name, a.avatar_url, a.type
      FROM conversation_members m
      INNER JOIN actors a ON a.id = m.actor_id
      WHERE m.conversation_id = ${id}`;

  const mine = members.find((m) => m.actor_id === actorId);

  return c.json({
    ...toConversationJson(conv),
    members: members.map((m) => ({
      actor_id: m.actor_id,
      handle: m.handle,
      display_name: m.display_name,
      avatar_url: m.avatar_url,
      type: m.type,
      role: m.role,
      joined_at: m.joined_at,
      left_at: m.left_at,
      group_nickname: m.group_nickname,
    })),
    my_settings: {
      muted_until: null,
      pinned: false,
      hidden_from_list: false,
      remark: null,
      group_nickname: mine?.group_nickname ?? null,
      last_read_event_id: null,
    },
  });
});

conversations.patch('/:id/my-settings', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  const input = UpdateMySettingsInputSchema.parse(await c.req.json());

  await requireActiveMember(sql, id, actorId);

  const mutedUntilValue = input.muted_until === undefined ? null : input.muted_until;
  await sql`UPDATE conversation_members SET
      muted_until      = CASE WHEN ${input.muted_until !== undefined}::boolean THEN ${mutedUntilValue}::timestamptz ELSE muted_until END,
      pinned           = COALESCE(${input.pinned ?? null}, pinned),
      hidden_from_list = COALESCE(${input.hidden_from_list ?? null}, hidden_from_list),
      remark           = CASE WHEN ${input.remark !== undefined}::boolean THEN ${input.remark ?? null} ELSE remark END,
      group_nickname   = CASE WHEN ${input.group_nickname !== undefined}::boolean THEN ${input.group_nickname ?? null} ELSE group_nickname END
      WHERE conversation_id = ${id} AND actor_id = ${actorId}`;
  return c.body(null, 204);
});

conversations.delete('/:id', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  await sql`UPDATE conversation_members SET hidden_from_list = true
    WHERE conversation_id = ${id} AND actor_id = ${actorId}`;
  return c.body(null, 204);
});

conversations.post('/:id/clear', async (c) => {
  const sql: Sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');
  await requireActiveMember(sql, id, actorId);
  await appendEvent(sql, {
    conversationId: id,
    actorId,
    type: 'conversation.cleared',
    payload: { cleared_by_actor_id: actorId },
  });
  return c.body(null, 204);
});

function toConversationJson(conv: DbConversation) {
  return {
    id: conv.id,
    type: conv.type,
    group_name: conv.group_name,
    group_avatar_url: conv.group_avatar_url,
    group_description: conv.group_description,
    group_announcement: conv.group_announcement,
    is_discoverable: conv.is_discoverable,
    created_at: conv.created_at,
    created_by: conv.created_by,
    last_event_at: conv.last_event_at,
    dissolved_at: conv.dissolved_at,
  };
}
