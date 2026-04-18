import type { Sql } from '../db';
import { evictAuthCacheFor } from '../lib/auth-cache';

/**
 * Actor deletion — single source of truth for the cascade.
 *
 * WeChat / Slack semantics (NOT Telegram's): we keep `display_name`,
 * `avatar_url`, and `bio` intact so historical messages still read as
 * "Bob Lee said …" with the original face attached. The client paints
 * a greyscale-dimmed avatar + italic muted name whenever it sees
 * `actor.deleted_at != null`, so retirement is a single-sentinel
 * operation — no need to rewrite history.
 *
 * What we DO touch:
 *   • `actors.deleted_at` + `status = 'deleted'` — the sentinel
 *   • `actors.handle = NULL` — release the global-unique namespace so
 *     the username can be re-registered (no squatting)
 *   • Hard-delete friendships / friend_requests / actor_reactions /
 *     push_subscriptions — these are relational state the actor can no
 *     longer participate in; leaving them dangling would force every
 *     list query to carry a deleted_at filter
 *   • API keys (for agents) → revoked
 *   • Better Auth sessions (for humans) → purged
 *   • Group memberships → `left_at = now()`; ownership transfers to the
 *     earliest-joined admin (else member), or the group dissolves
 *   • Direct memberships → untouched; the peer is structural identity
 *   • In-isolate auth L1 cache → evicted
 *
 * Two entry points:
 *   • `deleteAgentActor(sql, agentId)` — removes an agent
 *   • `deleteHumanActor(sql, userActorId, authUserId)` — removes a human;
 *     cascades to every owned agent first, then purges auth sessions
 */

export async function deleteAgentActor(sql: Sql, agentId: string): Promise<void> {
  // Revoke every live API key. The FK cascade only fires on hard-delete
  // of the agent row; we soft-delete, so mark keys revoked explicitly.
  await sql`UPDATE api_keys
     SET revoked_at = now(), revoked_reason = 'actor_deleted'
     WHERE agent_id = ${agentId} AND revoked_at IS NULL`;
  await retireActorWithCascade(sql, agentId);
}

export async function deleteHumanActor(
  sql: Sql,
  userActorId: string,
  authUserId: string,
): Promise<void> {
  // Retire every owned agent first. Top-down is cleaner (the owner's
  // own actor disappears after its property), and if we ever switch to
  // hard-delete the `agents.owner_id ON DELETE RESTRICT` FK requires it.
  const owned = await sql<{ actor_id: string }[]>`
    SELECT actor_id FROM agents WHERE owner_id = ${userActorId}`;
  for (const { actor_id } of owned) await deleteAgentActor(sql, actor_id);

  // Invalidate every Better Auth session for this user — existing cookies
  // stop resolving on the next request (the auth middleware also filters
  // `actors.deleted_at`, so a cached L1 hit fails within its 60s TTL).
  await sql`DELETE FROM auth_session WHERE user_id = ${authUserId}`;

  await retireActorWithCascade(sql, userActorId);
}

/**
 * Shared cascade core used by both entry points. Flips the `deleted_at`
 * sentinel, nulls the handle, hard-cleans all bilateral-relation tables,
 * transfers owned-group ownership, closes group memberships, and evicts
 * the auth cache. Intentionally private — callers should go through
 * `deleteAgentActor` or `deleteHumanActor` so the agent-specific and
 * human-specific pre-steps (key revocation, session purge) aren't
 * accidentally skipped.
 */
async function retireActorWithCascade(sql: Sql, actorId: string): Promise<void> {
  await sql`UPDATE actors SET
     deleted_at = now(),
     status     = 'deleted',
     handle     = NULL,
     updated_at = now()
     WHERE id = ${actorId}`;

  // Relationship tables: hard-delete. A lingering friendship pointing at
  // a tombstone would force every list query to filter it out; pending
  // requests would stall the other side's UI indefinitely.
  await sql`DELETE FROM friendships
     WHERE actor_a_id = ${actorId} OR actor_b_id = ${actorId}`;
  await sql`DELETE FROM friend_requests
     WHERE from_actor_id = ${actorId} OR to_actor_id = ${actorId}`;
  await sql`DELETE FROM actor_reactions
     WHERE actor_id = ${actorId} OR reactor_id = ${actorId}`;
  await sql`DELETE FROM push_subscriptions WHERE actor_id = ${actorId}`;

  // Ownership transfer: any group where this actor holds `role = 'owner'`
  // gets promoted to the earliest-joined admin (else member); if nobody
  // else is active, the group is dissolved.
  await transferOrDissolveOwnedGroups(sql, actorId);

  // Close GROUP memberships only — the actor is no longer an active
  // participant, shouldn't count in mosaics / member lists / unread
  // targeting. DIRECT chats keep both memberships open because the peer
  // is structural identity: "Alice's chat with Bob" is still that chat
  // even after Bob leaves the platform. The UI resolves the peer by id,
  // paints the tombstone avatar style, and disables outbound send.
  await sql`UPDATE conversation_members cm
     SET left_at = now()
     FROM conversations c
     WHERE cm.conversation_id = c.id
       AND cm.actor_id = ${actorId}
       AND cm.left_at IS NULL
       AND c.type = 'group'`;

  // Bust the in-isolate auth cache so a cached API-key or session hit
  // doesn't survive past revocation within its 60s TTL.
  evictAuthCacheFor(actorId);
}

async function transferOrDissolveOwnedGroups(sql: Sql, actorId: string): Promise<void> {
  const owned = await sql<{ conversation_id: string }[]>`
    SELECT cm.conversation_id
      FROM conversation_members cm
      INNER JOIN conversations c ON c.id = cm.conversation_id
      WHERE cm.actor_id = ${actorId}
        AND cm.role = 'owner'
        AND cm.left_at IS NULL
        AND c.type = 'group'
        AND c.dissolved_at IS NULL`;

  for (const { conversation_id } of owned) {
    // Successor ranking: existing admins win over regular members; within
    // each tier, earliest joined. Excludes the departing actor.
    const succ = await sql<{ actor_id: string }[]>`
      SELECT actor_id FROM conversation_members
       WHERE conversation_id = ${conversation_id}
         AND actor_id <> ${actorId}
         AND left_at IS NULL
       ORDER BY (role = 'admin') DESC, joined_at ASC
       LIMIT 1`;
    const successor = succ[0];
    if (successor) {
      await sql`UPDATE conversation_members
         SET role = 'owner'
         WHERE conversation_id = ${conversation_id}
           AND actor_id = ${successor.actor_id}`;
    } else {
      // Empty group → dissolve.
      await sql`UPDATE conversations
         SET dissolved_at = now()
         WHERE id = ${conversation_id} AND dissolved_at IS NULL`;
    }
  }
}
