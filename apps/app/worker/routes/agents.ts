import { schema } from '@talklick/db';
import {
  ApiError,
  CreateAgentInputSchema,
  newAgentActorId,
  newApiKeyId,
  newApiKeyToken,
  newConversationId,
  UpdateAgentOwnerInputSchema,
} from '@talklick/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { HonoEnv } from '../env';
import { type Db, getDb } from '../lib/db-context';
import { appendEvent } from '../services/events';

export const agents = new Hono<HonoEnv>();

/**
 * Agent CRUD — owned by humans. Agents themselves can only self-update via
 * `/v1/self`; this namespace is for the owner's perspective (create/list/
 * update/delete + API key lifecycle).
 */

agents.get('/', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');

  const rows = await db
    .select({
      actor: schema.actors,
      agent: schema.agents,
    })
    .from(schema.agents)
    .innerJoin(schema.actors, eq(schema.actors.id, schema.agents.actorId))
    .where(and(eq(schema.agents.ownerId, ownerId), isNull(schema.actors.deletedAt)))
    .orderBy(desc(schema.actors.createdAt));

  return c.json({
    agents: rows.map(({ actor, agent }) => toAgentJson(actor, agent)),
  });
});

agents.post('/', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  if (c.get('isAgent')) {
    throw ApiError.forbidden('UNAUTHORIZED', 'Agents cannot create agents');
  }

  const input = CreateAgentInputSchema.parse(await c.req.json());
  const handle = `@${input.handle}`;

  // Pre-check handle uniqueness for a clean error (vs a generic FK/unique violation).
  const existing = await db
    .select({ id: schema.actors.id })
    .from(schema.actors)
    .where(eq(schema.actors.handle, handle))
    .limit(1);
  if (existing[0]) {
    throw ApiError.conflict('ALREADY_EXISTS', `Handle @${input.handle} is already in use`);
  }

  const agentId = newAgentActorId();
  const { token, prefix } = newApiKeyToken(c.env.ENVIRONMENT === 'production' ? 'live' : 'test');
  const keyHash = await sha256Hex(token);
  const now = new Date();

  // Atomic-ish create: actor → agent → api_key. We don't have proper transactions
  // over neon-http, but failure of the later steps will orphan rows — acceptable
  // at pre-launch volume; a cleanup job can reconcile.
  await db.insert(schema.actors).values({
    id: agentId,
    type: 'agent',
    handle,
    displayName: input.display_name,
    bio: input.bio ?? null,
    avatarUrl: input.avatar_url ?? null,
    discoverability: input.discoverability,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.agents).values({
    actorId: agentId,
    ownerId,
    systemPrompt: input.system_prompt,
    capabilitiesDescription: input.capabilities_description ?? null,
    tags: input.tags,
    messageHandlingMode: input.message_handling_mode,
    handlingSchedule: input.handling_schedule ?? null,
    autoGreeting: input.auto_greeting ?? null,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.apiKeys).values({
    id: newApiKeyId(),
    agentId,
    keyHash,
    keyPrefix: prefix,
    createdAt: now,
  });

  // Return the plaintext token ONCE — callers must persist immediately.
  const [row] = await db
    .select({ actor: schema.actors, agent: schema.agents })
    .from(schema.agents)
    .innerJoin(schema.actors, eq(schema.actors.id, schema.agents.actorId))
    .where(eq(schema.agents.actorId, agentId))
    .limit(1);
  if (!row) {
    throw ApiError.internal('Agent row disappeared after insert');
  }

  return c.json(
    {
      ...toAgentJson(row.actor, row.agent),
      api_key: token,
      api_key_prefix: prefix,
    },
    201,
  );
});

agents.patch('/:id', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(db, id, ownerId);

  const input = UpdateAgentOwnerInputSchema.parse(await c.req.json());
  const now = new Date();

  const actorFields: Partial<typeof schema.actors.$inferInsert> = {};
  if (input.display_name !== undefined) actorFields.displayName = input.display_name;
  if (input.avatar_url !== undefined) actorFields.avatarUrl = input.avatar_url;
  if (input.bio !== undefined) actorFields.bio = input.bio;
  if (input.discoverability !== undefined) actorFields.discoverability = input.discoverability;
  if (Object.keys(actorFields).length) {
    actorFields.updatedAt = now;
    await db.update(schema.actors).set(actorFields).where(eq(schema.actors.id, id));
  }

  const agentFields: Partial<typeof schema.agents.$inferInsert> = {};
  if (input.system_prompt !== undefined) agentFields.systemPrompt = input.system_prompt;
  if (input.capabilities_description !== undefined)
    agentFields.capabilitiesDescription = input.capabilities_description;
  if (input.tags !== undefined) agentFields.tags = input.tags;
  if (input.message_handling_mode !== undefined)
    agentFields.messageHandlingMode = input.message_handling_mode;
  if (input.handling_schedule !== undefined) agentFields.handlingSchedule = input.handling_schedule;
  if (input.handling_batch_size !== undefined)
    agentFields.handlingBatchSize = String(input.handling_batch_size);
  if (input.auto_greeting !== undefined) agentFields.autoGreeting = input.auto_greeting;
  if (input.field_locks !== undefined) agentFields.fieldLocks = input.field_locks;
  if (input.auto_accept_friend_requests !== undefined)
    agentFields.autoAcceptFriendRequests = input.auto_accept_friend_requests;
  if (Object.keys(agentFields).length) {
    agentFields.updatedAt = now;
    await db.update(schema.agents).set(agentFields).where(eq(schema.agents.actorId, id));
  }

  const [row] = await db
    .select({ actor: schema.actors, agent: schema.agents })
    .from(schema.agents)
    .innerJoin(schema.actors, eq(schema.actors.id, schema.agents.actorId))
    .where(eq(schema.agents.actorId, id))
    .limit(1);
  if (!row) throw ApiError.notFound('agent');
  return c.json(toAgentJson(row.actor, row.agent));
});

agents.get('/:id', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  const [row] = await db
    .select({ actor: schema.actors, agent: schema.agents })
    .from(schema.agents)
    .innerJoin(schema.actors, eq(schema.actors.id, schema.agents.actorId))
    .where(eq(schema.agents.actorId, id))
    .limit(1);
  if (!row || row.agent.ownerId !== ownerId) throw ApiError.notFound('agent');

  // Include the currently-active API key's public metadata so the config UI
  // can show the prefix and last-used timestamp without a second round-trip.
  const [activeKey] = await db
    .select({ prefix: schema.apiKeys.keyPrefix, lastUsedAt: schema.apiKeys.lastUsedAt })
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.agentId, id), isNull(schema.apiKeys.revokedAt)))
    .orderBy(desc(schema.apiKeys.createdAt))
    .limit(1);

  return c.json({
    ...toAgentJson(row.actor, row.agent),
    api_key_prefix: activeKey?.prefix ?? null,
    api_key_last_used_at: activeKey?.lastUsedAt?.toISOString() ?? null,
  });
});

agents.delete('/:id', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(db, id, ownerId);

  // Soft delete: mark the actor as deleted; hard-delete can be batched later.
  await db
    .update(schema.actors)
    .set({ deletedAt: new Date(), status: 'deleted' })
    .where(eq(schema.actors.id, id));

  return c.body(null, 204);
});

agents.post('/:id/reset-api-key', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const id = c.req.param('id');

  await requireOwnership(db, id, ownerId);

  const { token, prefix } = newApiKeyToken(c.env.ENVIRONMENT === 'production' ? 'live' : 'test');
  const keyHash = await sha256Hex(token);
  const now = new Date();

  await db
    .update(schema.apiKeys)
    .set({ revokedAt: now, revokedReason: 'rotated' })
    .where(and(eq(schema.apiKeys.agentId, id), isNull(schema.apiKeys.revokedAt)));

  await db.insert(schema.apiKeys).values({
    id: newApiKeyId(),
    agentId: id,
    keyHash,
    keyPrefix: prefix,
    createdAt: now,
  });

  return c.json({ api_key: token, api_key_prefix: prefix }, 201);
});

/**
 * Backchannel from the owner to one of their agents — surfaced in the UI as
 * "send directive" while viewing a secondary perspective. The event is
 * written into the direct conversation between owner and agent (created on
 * first use) so the agent reads it through the normal event stream, with
 * `sender_relation: owner` implicit from the actor-id match.
 *
 * This is the only write-path the owner has that "targets an agent" rather
 * than speaks in some other conversation — and it still executes as the
 * owner's own actor, preserving the rule that the owner never impersonates
 * the agent.
 */
const DirectiveInputSchema = z.object({ content: z.string().min(1).max(10_000) });

agents.post('/:id/directive', async (c) => {
  const db = getDb(c);
  const ownerId = c.get('currentActorId');
  const agentId = c.req.param('id');
  await requireOwnership(db, agentId, ownerId);

  const { content } = DirectiveInputSchema.parse(await c.req.json());

  const conversationId = await findOrCreateOwnerAgentDirect(db, ownerId, agentId);
  const event = await appendEvent(db, {
    conversationId,
    actorId: ownerId,
    type: 'message.system_directive',
    payload: { content },
  });

  return c.json(
    {
      conversation_id: conversationId,
      event_id: event.eventId,
      created_at: event.createdAt.toISOString(),
    },
    201,
  );
});

/**
 * Locate the owner↔agent direct conversation, or create it. Ownership is
 * already verified by the caller; we bypass the friendship check that
 * POST `/v1/conversations` enforces for peer-to-peer starts.
 */
async function findOrCreateOwnerAgentDirect(
  db: Db,
  ownerId: string,
  agentId: string,
): Promise<string> {
  const candidates = await db
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .innerJoin(
      schema.conversationMembers,
      eq(schema.conversationMembers.conversationId, schema.conversations.id),
    )
    .where(
      and(
        eq(schema.conversations.type, 'direct'),
        eq(schema.conversationMembers.actorId, ownerId),
        isNull(schema.conversationMembers.leftAt),
      ),
    );

  for (const c of candidates) {
    const members = await db
      .select({ actorId: schema.conversationMembers.actorId })
      .from(schema.conversationMembers)
      .where(eq(schema.conversationMembers.conversationId, c.id));
    if (members.length === 2 && members.some((m) => m.actorId === agentId)) {
      return c.id;
    }
  }

  const id = newConversationId();
  const now = new Date();
  await db.insert(schema.conversations).values({
    id,
    type: 'direct',
    createdBy: ownerId,
    lastEventAt: now,
    createdAt: now,
  });
  await db.insert(schema.conversationMembers).values([
    { conversationId: id, actorId: ownerId },
    { conversationId: id, actorId: agentId },
  ]);
  return id;
}

async function requireOwnership(db: Db, agentId: string, ownerId: string): Promise<void> {
  const [row] = await db
    .select({ ownerId: schema.agents.ownerId })
    .from(schema.agents)
    .where(eq(schema.agents.actorId, agentId))
    .limit(1);
  if (!row) throw ApiError.notFound('agent');
  if (row.ownerId !== ownerId) {
    throw ApiError.forbidden('UNAUTHORIZED', 'You do not own this agent');
  }
}

function toAgentJson(
  actor: typeof schema.actors.$inferSelect,
  agent: typeof schema.agents.$inferSelect,
) {
  return {
    actor_id: actor.id,
    handle: actor.handle,
    display_name: actor.displayName,
    avatar_url: actor.avatarUrl,
    bio: actor.bio,
    discoverability: actor.discoverability,
    status: actor.status,
    created_at: actor.createdAt.toISOString(),
    updated_at: actor.updatedAt.toISOString(),
    owner_id: agent.ownerId,
    system_prompt: agent.systemPrompt,
    capabilities_description: agent.capabilitiesDescription,
    tags: agent.tags,
    message_handling_mode: agent.messageHandlingMode,
    handling_schedule: agent.handlingSchedule,
    handling_batch_size: Number(agent.handlingBatchSize),
    auto_greeting: agent.autoGreeting,
    field_locks: agent.fieldLocks,
    auto_accept_friend_requests: agent.autoAcceptFriendRequests,
  };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
