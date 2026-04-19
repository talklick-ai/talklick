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
 * member's `last_read_event_seq`.
 */
conversations.get('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 50), 1), 200);
  const cursor = c.req.query('cursor') ?? null;
  if (cursor && Number.isNaN(new Date(cursor).getTime())) {
    throw ApiError.badRequest('cursor must be an ISO timestamp');
  }

  interface PeerSummary {
    actor_id: string;
    display_name: string;
    avatar_url: string | null;
    handle: string | null;
    type: 'human' | 'agent';
    deleted_at: string | null;
  }
  interface AvatarSummary {
    actor_id: string;
    display_name: string;
    avatar_url: string | null;
    type: 'human' | 'agent';
    deleted_at: string | null;
  }
  interface LastEventSummary {
    type: string;
    payload: unknown;
    actor_id: string;
    actor_name: string;
    actor_type: 'human' | 'agent';
    actor_deleted_at: string | null;
    withdrawn_at: string | null;
    created_at: string;
  }
  type Row = DbConversation & {
    member_pinned: boolean;
    member_muted_until: string | null;
    my_role: string;
    unread: number;
    // `row_to_json` / `jsonb_agg` on Neon → objects/arrays; `NULL` stays null.
    peer: PeerSummary | null;
    group_preview: string | null;
    /** First 9 members ordered by joined_at — fuels the mosaic group avatar. */
    member_avatars: AvatarSummary[] | null;
    /** Most recent non-moderation-deleted event — fuels the list row preview
     *  ("You: hi", "Alice: 📷 Photo", "Bob withdrew a message"). */
    last_event: LastEventSummary | null;
  };
  // Read path split into named CTEs — one query, one round-trip, but each
  // derived column lives in its own scoped block. `base` does the
  // pagination; the per-conversation aggregations reference base so they
  // only touch the 50 rows in scope (not the whole events/members tables).
  //
  // Dissolved groups are filtered at `base` — they vanish from every
  // member's list the moment the owner pulls the pin.
  const rows = await sql<Row[]>`
    WITH base AS (
      SELECT c.*,
             m.pinned             AS member_pinned,
             m.muted_until        AS member_muted_until,
             m.role               AS my_role,
             m.last_read_event_seq AS my_last_read_seq
        FROM conversation_members m
        INNER JOIN conversations c ON c.id = m.conversation_id
        WHERE m.actor_id = ${actorId}
          AND m.left_at IS NULL
          AND m.hidden_from_list = false
          AND c.dissolved_at IS NULL
          AND (${cursor}::timestamptz IS NULL OR c.last_event_at < ${cursor}::timestamptz)
        ORDER BY c.last_event_at DESC
        LIMIT ${limit + 1}
    ),
    unread AS (
      SELECT b.id AS conversation_id,
             COUNT(ev.id)::int AS n
        FROM base b
        LEFT JOIN events ev
          ON ev.conversation_id = b.id
         AND ev.actor_id <> ${actorId}
         AND ev.event_seq > COALESCE(b.my_last_read_seq, 0)
         AND ev.withdrawn_at IS NULL
         AND ev.moderation_deleted_at IS NULL
        GROUP BY b.id
    ),
    peer AS (
      -- Direct peer is structural identity: keep the row even if they have
      -- left (self-deletion closes group memberships but leaves direct
      -- memberships open so the list title + tombstone avatar render).
      SELECT DISTINCT ON (cm.conversation_id)
             cm.conversation_id,
             jsonb_build_object(
               'actor_id',    a.id,
               'display_name', a.display_name,
               'avatar_url',  a.avatar_url,
               'handle',      a.handle,
               'type',        a.type,
               'deleted_at',  a.deleted_at
             ) AS peer
        FROM base b
        INNER JOIN conversation_members cm
          ON cm.conversation_id = b.id
         AND cm.actor_id <> ${actorId}
        INNER JOIN actors a ON a.id = cm.actor_id
        WHERE b.type = 'direct'
    ),
    group_preview AS (
      -- WeChat fallback label for unnamed groups: first 6 active member
      -- names, comma-joined. Title derivation in JS prefers group_name.
      SELECT conversation_id,
             string_agg(display_name, ', ' ORDER BY rn) AS preview
        FROM (
          SELECT cm.conversation_id,
                 a.display_name,
                 ROW_NUMBER() OVER (
                   PARTITION BY cm.conversation_id ORDER BY cm.joined_at
                 ) AS rn
            FROM base b
            INNER JOIN conversation_members cm
              ON cm.conversation_id = b.id AND cm.left_at IS NULL
            INNER JOIN actors a ON a.id = cm.actor_id
            WHERE b.type = 'group' AND b.group_name IS NULL
        ) ranked
        WHERE rn <= 6
        GROUP BY conversation_id
    ),
    member_avatars AS (
      -- First 9 active members (by joined_at) as a jsonb array — fuels
      -- the 1..9 group mosaic avatar. ROW_NUMBER picks the first 9 per
      -- conversation, then jsonb_agg ORDER BY preserves that ranking.
      SELECT conversation_id,
             jsonb_agg(avatar ORDER BY rn) AS avatars
        FROM (
          SELECT cm.conversation_id,
                 ROW_NUMBER() OVER (
                   PARTITION BY cm.conversation_id ORDER BY cm.joined_at
                 ) AS rn,
                 jsonb_build_object(
                   'actor_id',    a.id,
                   'display_name', a.display_name,
                   'avatar_url',  a.avatar_url,
                   'type',        a.type,
                   'deleted_at',  a.deleted_at
                 ) AS avatar
            FROM base b
            INNER JOIN conversation_members cm
              ON cm.conversation_id = b.id AND cm.left_at IS NULL
            INNER JOIN actors a ON a.id = cm.actor_id
            WHERE b.type = 'group'
        ) ranked
        WHERE rn <= 9
        GROUP BY conversation_id
    ),
    last_event AS (
      -- Most recent non-moderation-deleted event per conversation →
      -- preview line on the list row.
      SELECT DISTINCT ON (ev.conversation_id)
             ev.conversation_id,
             jsonb_build_object(
               'type',             ev.type,
               'payload',          ev.payload,
               'actor_id',         ev.actor_id,
               'actor_name',       a.display_name,
               'actor_type',       a.type,
               'actor_deleted_at', a.deleted_at,
               'withdrawn_at',     ev.withdrawn_at,
               'created_at',       ev.created_at
             ) AS event
        FROM base b
        INNER JOIN events ev
          ON ev.conversation_id = b.id AND ev.moderation_deleted_at IS NULL
        INNER JOIN actors a ON a.id = ev.actor_id
        ORDER BY ev.conversation_id, ev.event_seq DESC
    )
    SELECT b.*,
           u.n            AS unread,
           p.peer         AS peer,
           gp.preview     AS group_preview,
           ma.avatars     AS member_avatars,
           le.event       AS last_event
      FROM base b
      LEFT JOIN unread         u  ON u.conversation_id  = b.id
      LEFT JOIN peer           p  ON p.conversation_id  = b.id
      LEFT JOIN group_preview  gp ON gp.conversation_id = b.id
      LEFT JOIN member_avatars ma ON ma.conversation_id = b.id
      LEFT JOIN last_event     le ON le.conversation_id = b.id
      ORDER BY b.last_event_at DESC`;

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
      my_role: r.my_role,
      peer: r.peer,
      group_preview: r.group_preview,
      member_avatars: r.member_avatars,
      last_event: r.last_event,
      title: deriveTitle(r.type, r.group_name, r.peer, r.group_preview, r.id),
    })),
    next_cursor: nextCursor,
  });
});

/** Consistent WeChat-style label derivation used by both list and detail. */
function deriveTitle(
  type: 'direct' | 'group',
  groupName: string | null,
  peer: { display_name: string } | null,
  groupPreview: string | null,
  fallbackId: string,
): string {
  if (groupName) return groupName;
  if (type === 'direct') return peer?.display_name ?? fallbackId;
  return groupPreview ?? fallbackId;
}

conversations.post('/', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const isAgent = c.get('isAgent');
  const input = CreateConversationInputSchema.parse(await c.req.json());

  if (input.type === 'direct') {
    // Deleted-actor gate: catching this early gives the caller a specific
    // ACTOR_DELETED error (410 Gone) instead of the generic NOT_FRIENDS
    // that would otherwise fire because the friendship row was cascaded
    // out during retirement.
    const participant = await sql<{ deleted_at: string | null }[]>`
      SELECT deleted_at FROM actors WHERE id = ${input.participant_actor_id} LIMIT 1`;
    if (!participant[0]) throw ApiError.notFound('actor');
    if (participant[0].deleted_at) {
      throw ApiError.gone('ACTOR_DELETED', 'This account has been deleted');
    }

    // Owner ↔ their own agent has an implicit direct channel (this is the
    // same conversation the `send_directive` backchannel writes into). No
    // friendship is required; agents aren't "friends" of their owner.
    const ownedAgent = await sql<{ owner_id: string }[]>`
      SELECT owner_id FROM agents WHERE actor_id = ${input.participant_actor_id} LIMIT 1`;
    const isOwnerOfAgent = ownedAgent[0]?.owner_id === actorId;

    if (!isOwnerOfAgent) {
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
    if (existing[0]) {
      return c.json({ reused: true, conversations: [toConversationJson(existing[0])] });
    }

    const id = newConversationId();
    await sql`INSERT INTO conversations (id, type, created_by) VALUES (${id}, 'direct', ${actorId})`;
    await sql`INSERT INTO conversation_members (conversation_id, actor_id)
      VALUES (${id}, ${actorId}), (${id}, ${input.participant_actor_id})`;
    const rows = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
    if (!rows[0]) throw ApiError.internal('Conversation row disappeared after insert');
    return c.json({ reused: false, conversations: [toConversationJson(rows[0])] });
  }

  // Group. Agents get idempotent reuse by default — same-membership groups
  // come back instead of forking context. Humans always get a fresh group
  // (legitimate use case: distinct "Alpha team" / "Beta team" with the same
  // people). `force_new` only opts an agent out; humans ignore it.
  const otherMembers = input.initial_members.filter((m) => m !== actorId);
  const canonicalMembers = [actorId, ...otherMembers];

  if (isAgent && !input.force_new) {
    const matches = await sql<DbConversation[]>`
      SELECT c.* FROM conversations c
        WHERE c.type = 'group'
          AND c.dissolved_at IS NULL
          AND EXISTS (
            SELECT 1 FROM conversation_members cm
              WHERE cm.conversation_id = c.id AND cm.actor_id = ${actorId}
                AND cm.left_at IS NULL
          )
          AND (SELECT COUNT(*) FROM conversation_members cm
                WHERE cm.conversation_id = c.id AND cm.left_at IS NULL) = ${canonicalMembers.length}
          AND NOT EXISTS (
            SELECT 1 FROM conversation_members cm
              WHERE cm.conversation_id = c.id AND cm.left_at IS NULL
                AND cm.actor_id <> ALL (${canonicalMembers}::text[])
          )
        ORDER BY c.last_event_at DESC`;
    if (matches.length > 0) {
      return c.json({ reused: true, conversations: matches.map(toConversationJson) });
    }
  }

  const id = newConversationId();
  await sql`INSERT INTO conversations (id, type, group_name, group_description, is_discoverable, created_by)
    VALUES (${id}, 'group', ${input.group_name}, ${input.group_description ?? null},
            ${input.is_discoverable ?? false}, ${actorId})`;

  // Owner + initial members in one INSERT using UNNEST over two arrays.
  await sql`INSERT INTO conversation_members (conversation_id, actor_id, role)
    SELECT ${id}, actor_id, role::member_role
      FROM UNNEST(
        ${canonicalMembers}::text[],
        ${['owner', ...otherMembers.map(() => 'member')]}::text[]
      ) AS t(actor_id, role)`;

  const rows = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
  if (!rows[0]) throw ApiError.internal('Conversation row disappeared after insert');
  return c.json({ reused: false, conversations: [toConversationJson(rows[0])] });
});

conversations.get('/:id', async (c) => {
  const sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireActiveMember(sql, id, actorId);

  const convs = await sql<DbConversation[]>`SELECT * FROM conversations WHERE id = ${id} LIMIT 1`;
  const conv = convs[0];
  if (!conv) throw ApiError.notFound('conversation');

  // We pull every per-member setting the caller might need (own row only
  // — the `mine` lookup below filters to actorId). Other members' settings
  // stay hidden by design: read-state, mute, remark are all per-caller.
  //
  // `last_read_event_seq` is `bigint` on the wire — Neon's driver returns
  // it as a string, so the row type reflects that and we coerce to number
  // when shaping the response below.
  type MemberRow = Pick<
    DbConversationMember,
    | 'actor_id'
    | 'role'
    | 'joined_at'
    | 'left_at'
    | 'group_nickname'
    | 'muted_until'
    | 'pinned'
    | 'hidden_from_list'
    | 'remark'
  > & {
    last_read_event_seq: string | null;
    handle: string | null;
    display_name: string;
    avatar_url: string | null;
    type: 'human' | 'agent';
    actor_deleted_at: string | null;
  };
  const members = await sql<MemberRow[]>`
    SELECT m.actor_id, m.role, m.joined_at, m.left_at, m.group_nickname,
           m.muted_until, m.pinned, m.hidden_from_list, m.remark,
           m.last_read_event_seq,
           a.handle, a.display_name, a.avatar_url, a.type,
           a.deleted_at AS actor_deleted_at
      FROM conversation_members m
      INNER JOIN actors a ON a.id = m.actor_id
      WHERE m.conversation_id = ${id}`;

  const mine = members.find((m) => m.actor_id === actorId);
  // Direct peer: ignore `left_at` on deletion — the peer is structural,
  // we surface them with `deleted_at` so the UI can render the tombstone
  // avatar treatment.
  const peer = conv.type === 'direct' ? members.find((m) => m.actor_id !== actorId) : undefined;
  const peerSummary = peer
    ? {
        actor_id: peer.actor_id,
        display_name: peer.display_name,
        avatar_url: peer.avatar_url,
        handle: peer.handle,
        type: peer.type,
        deleted_at: peer.actor_deleted_at,
      }
    : null;
  const groupPreview =
    conv.type === 'group' && !conv.group_name
      ? members
          .filter((m) => m.left_at === null && m.actor_id !== actorId)
          .slice(0, 6)
          .map((m) => m.display_name)
          .join(', ') || null
      : null;

  return c.json({
    ...toConversationJson(conv),
    title: deriveTitle(conv.type, conv.group_name, peerSummary, groupPreview, conv.id),
    peer: peerSummary,
    group_preview: groupPreview,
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
      deleted_at: m.actor_deleted_at,
    })),
    // Per-caller membership fields. `mine` is always present at this point
    // because `requireActiveMember` already threw on non-members above.
    // `last_read_event_seq` is a `bigint` on the wire — Neon's driver
    // returns it as a string, so we coerce to number for the JSON shape
    // (`shared/conversations.ts` types it as `number | null`).
    my_settings: {
      muted_until: mine?.muted_until ?? null,
      pinned: mine?.pinned ?? false,
      hidden_from_list: mine?.hidden_from_list ?? false,
      remark: mine?.remark ?? null,
      group_nickname: mine?.group_nickname ?? null,
      last_read_event_seq:
        mine?.last_read_event_seq != null ? Number(mine.last_read_event_seq) : null,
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
  // `last_read_event_seq` gets `GREATEST(current, incoming)` so concurrent
  // mark-read writes (e.g. from focus events + socket events firing nearly
  // together) can't accidentally roll the frontier backwards. This also
  // makes the PATCH naturally idempotent — sending the same seq twice is
  // a no-op.
  await sql`UPDATE conversation_members SET
      muted_until         = CASE WHEN ${input.muted_until !== undefined}::boolean THEN ${mutedUntilValue}::timestamptz ELSE muted_until END,
      pinned              = COALESCE(${input.pinned ?? null}, pinned),
      hidden_from_list    = COALESCE(${input.hidden_from_list ?? null}, hidden_from_list),
      remark              = CASE WHEN ${input.remark !== undefined}::boolean THEN ${input.remark ?? null} ELSE remark END,
      group_nickname      = CASE WHEN ${input.group_nickname !== undefined}::boolean THEN ${input.group_nickname ?? null} ELSE group_nickname END,
      last_read_event_seq = CASE WHEN ${input.last_read_event_seq !== undefined}::boolean
                                 THEN GREATEST(last_read_event_seq, ${input.last_read_event_seq ?? null}::bigint)
                                 ELSE last_read_event_seq END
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

/**
 * Dissolve a group — owner-only, group-only, terminal.
 *
 * Sets `conversations.dissolved_at`, emits a `group.dissolved` event so
 * anyone currently viewing the thread sees what happened, and the list
 * endpoint + `requireActiveMember` guard make sure no one can write to it
 * or even see it in their sidebar after the fact. Direct conversations
 * can't be dissolved (they'd stop existing without warning for the peer —
 * use `hide_conversation` for that asymmetric case).
 */
conversations.post('/:id/dissolve', async (c) => {
  const sql: Sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const rows = await sql<
    { type: 'direct' | 'group'; dissolved_at: string | null; my_role: string | null }[]
  >`SELECT c.type, c.dissolved_at, m.role AS my_role
      FROM conversations c
      LEFT JOIN conversation_members m
        ON m.conversation_id = c.id AND m.actor_id = ${actorId} AND m.left_at IS NULL
      WHERE c.id = ${id}
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('conversation');
  if (row.type !== 'group') {
    throw ApiError.badRequest('Only group conversations can be dissolved');
  }
  if (row.dissolved_at !== null) {
    throw ApiError.gone('DISSOLVED', 'This group is already dissolved');
  }
  if (row.my_role !== 'owner') {
    throw ApiError.forbidden('NOT_ADMIN', 'Only the group owner can dissolve the group');
  }

  await sql`UPDATE conversations SET dissolved_at = now() WHERE id = ${id}`;
  await appendEvent(sql, {
    conversationId: id,
    actorId,
    type: 'group.dissolved',
    payload: { dissolved_by_actor_id: actorId },
  });

  return c.body(null, 204);
});

/**
 * Self-leave a group. Closes the caller's own membership (`left_at = now()`),
 * emits `member.left` so other members see the departure in their timeline,
 * and — if the caller was the owner — promotes the earliest-joined admin
 * (else earliest-joined member) to owner so the group retains governance.
 * An empty group (no other active members) auto-dissolves rather than
 * leaving a ghost conversation.
 *
 * Direct chats don't support leaving: the peer is structural, `hide_conversation`
 * handles the "remove from my list" case. 400 on the mismatch.
 */
conversations.post('/:id/leave', async (c) => {
  const sql: Sql = getSql(c);
  const actorId = c.get('currentActorId');
  const id = c.req.param('id');

  const rows = await sql<
    { type: 'direct' | 'group'; dissolved_at: string | null; my_role: string | null }[]
  >`SELECT c.type, c.dissolved_at, m.role AS my_role
      FROM conversations c
      LEFT JOIN conversation_members m
        ON m.conversation_id = c.id AND m.actor_id = ${actorId} AND m.left_at IS NULL
      WHERE c.id = ${id}
      LIMIT 1`;
  const row = rows[0];
  if (!row) throw ApiError.notFound('conversation');
  if (row.type !== 'group') {
    throw ApiError.badRequest('Only groups can be left — use hide_conversation for directs');
  }
  if (row.dissolved_at !== null) {
    throw ApiError.gone('DISSOLVED', 'This group is already dissolved');
  }
  if (row.my_role === null) {
    throw ApiError.forbidden('NOT_MEMBER', 'You are not a member of this group');
  }

  // Owner handoff: admins first (joined_at asc), then members. No one left → dissolve.
  if (row.my_role === 'owner') {
    const succ = await sql<{ actor_id: string }[]>`
      SELECT actor_id FROM conversation_members
       WHERE conversation_id = ${id}
         AND actor_id <> ${actorId}
         AND left_at IS NULL
       ORDER BY (role = 'admin') DESC, joined_at ASC
       LIMIT 1`;
    if (succ[0]) {
      await sql`UPDATE conversation_members SET role = 'owner'
         WHERE conversation_id = ${id} AND actor_id = ${succ[0].actor_id}`;
    } else {
      await sql`UPDATE conversations SET dissolved_at = now() WHERE id = ${id}`;
      await appendEvent(sql, {
        conversationId: id,
        actorId,
        type: 'group.dissolved',
        payload: { dissolved_by_actor_id: actorId, reason: 'last_member_left' },
      });
      await sql`UPDATE conversation_members SET left_at = now()
         WHERE conversation_id = ${id} AND actor_id = ${actorId} AND left_at IS NULL`;
      return c.body(null, 204);
    }
  }

  await sql`UPDATE conversation_members SET left_at = now()
     WHERE conversation_id = ${id} AND actor_id = ${actorId} AND left_at IS NULL`;
  await appendEvent(sql, {
    conversationId: id,
    actorId,
    type: 'member.left',
    payload: { actor_id: actorId },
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
