/**
 * Integration-style tests against the dev Neon branch.
 *
 * These tests require DATABASE_URL_UNPOOLED to be set. When running in CI,
 * prefer Neon branches — see docs/design/testing-strategy.md.
 *
 * The tests are self-cleaning: each run creates ephemeral rows and deletes
 * them at the end.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, schema } from '@talklick/db';
import { eq, inArray } from 'drizzle-orm';
import { newConversationId, newHumanActorId } from '@talklick/shared';
import { appendEvent, listEvents } from './events';

const DB_URL = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

describe.skipIf(!DB_URL)('events service (live DB)', () => {
  // Lazily created so the `skipIf` actually skips without trying to connect.
  let db: ReturnType<typeof createDb>;
  const testActorAId = newHumanActorId();
  const testActorBId = newHumanActorId();
  const convId = newConversationId();

  beforeAll(async () => {
    db = createDb(DB_URL!);
    await db.insert(schema.actors).values([
      {
        id: testActorAId,
        type: 'human',
        handle: `@test_a_${Date.now()}`,
        displayName: 'Test A',
        status: 'active',
      },
      {
        id: testActorBId,
        type: 'human',
        handle: `@test_b_${Date.now()}`,
        displayName: 'Test B',
        status: 'active',
      },
    ]);
    await db.insert(schema.conversations).values({
      id: convId,
      type: 'direct',
      createdBy: testActorAId,
      lastEventAt: new Date(),
    });
    await db.insert(schema.conversationMembers).values([
      { conversationId: convId, actorId: testActorAId },
      { conversationId: convId, actorId: testActorBId },
    ]);
  });

  afterAll(async () => {
    await db.delete(schema.events).where(eq(schema.events.conversationId, convId));
    await db.delete(schema.conversationMembers).where(eq(schema.conversationMembers.conversationId, convId));
    await db.delete(schema.conversations).where(eq(schema.conversations.id, convId));
    await db
      .delete(schema.actors)
      .where(inArray(schema.actors.id, [testActorAId, testActorBId]));
  });

  it('appendEvent assigns increasing event_seq', async () => {
    const a = await appendEvent(db, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'hello 1', formatting: 'plain' },
    });
    const b = await appendEvent(db, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'hello 2', formatting: 'plain' },
    });
    expect(b.eventSeq).toBe(a.eventSeq + 1);
  });

  it('appendEvent is idempotent on client_id', async () => {
    const clientId = 'test-client-' + Date.now();
    const first = await appendEvent(db, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'idempotent', formatting: 'plain' },
      clientId,
    });
    const second = await appendEvent(db, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'different content', formatting: 'plain' },
      clientId,
    });
    expect(second.eventId).toBe(first.eventId);
    expect(second.eventSeq).toBe(first.eventSeq);
  });

  it('listEvents returns events in reverse chronological order', async () => {
    const { events } = await listEvents(db, { conversationId: convId, limit: 10 });
    expect(events.length).toBeGreaterThan(0);
    for (let i = 0; i < events.length - 1; i++) {
      expect(events[i]!.eventSeq).toBeGreaterThanOrEqual(events[i + 1]!.eventSeq);
    }
  });

  it('events.silent has triggers_notification=false', async () => {
    const result = await appendEvent(db, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'agent.silent',
      payload: { in_response_to_event_id: 'evt_x' },
    });
    const row = await db
      .select()
      .from(schema.events)
      .where(eq(schema.events.id, result.eventId))
      .limit(1);
    expect(row[0]?.triggersNotification).toBe(false);
  });
});
