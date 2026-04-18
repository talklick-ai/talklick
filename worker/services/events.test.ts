/**
 * Integration-style tests against the dev Neon branch.
 *
 * These tests require DATABASE_URL_UNPOOLED to be set. When running in CI,
 * prefer Neon branches — see docs/design/testing-strategy.md.
 *
 * The tests are self-cleaning: each run creates ephemeral rows and deletes
 * them at the end.
 */

import { newConversationId, newHumanActorId } from '@shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSql, type Sql } from '../db';
import { appendEvent, listEvents } from './events';

const DB_URL = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

describe.skipIf(!DB_URL)('events service (live DB)', () => {
  let sql: Sql;
  const testActorAId = newHumanActorId();
  const testActorBId = newHumanActorId();
  const convId = newConversationId();

  beforeAll(async () => {
    sql = createSql(DB_URL as string);
    await sql`INSERT INTO actors (id, type, handle, display_name, status)
      VALUES (${testActorAId}, 'human', ${`@test_a_${Date.now()}`}, 'Test A', 'active'),
             (${testActorBId}, 'human', ${`@test_b_${Date.now()}`}, 'Test B', 'active')`;
    await sql`INSERT INTO conversations (id, type, created_by)
      VALUES (${convId}, 'direct', ${testActorAId})`;
    await sql`INSERT INTO conversation_members (conversation_id, actor_id)
      VALUES (${convId}, ${testActorAId}), (${convId}, ${testActorBId})`;
  });

  afterAll(async () => {
    await sql`DELETE FROM events WHERE conversation_id = ${convId}`;
    await sql`DELETE FROM conversation_members WHERE conversation_id = ${convId}`;
    await sql`DELETE FROM conversations WHERE id = ${convId}`;
    await sql`DELETE FROM actors WHERE id = ANY(${[testActorAId, testActorBId]})`;
  });

  it('appendEvent assigns increasing event_seq', async () => {
    const a = await appendEvent(sql, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'hello 1', formatting: 'plain' },
    });
    const b = await appendEvent(sql, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'hello 2', formatting: 'plain' },
    });
    expect(b.eventSeq).toBe(a.eventSeq + 1);
  });

  it('appendEvent is idempotent on client_id', async () => {
    const clientId = `test-client-${Date.now()}`;
    const first = await appendEvent(sql, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'message.text',
      payload: { content: 'idempotent', formatting: 'plain' },
      clientId,
    });
    const second = await appendEvent(sql, {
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
    const { events } = await listEvents(sql, { conversationId: convId, limit: 10 });
    expect(events.length).toBeGreaterThan(0);
    for (let i = 0; i < events.length - 1; i++) {
      expect(Number(events[i]!.event_seq)).toBeGreaterThanOrEqual(Number(events[i + 1]!.event_seq));
    }
  });

  it('events.silent has triggers_notification=false', async () => {
    const result = await appendEvent(sql, {
      conversationId: convId,
      actorId: testActorAId,
      type: 'agent.silent',
      payload: { in_response_to_event_id: 'evt_x' },
    });
    const row = await sql<
      { triggers_notification: boolean }[]
    >`SELECT triggers_notification FROM events WHERE id = ${result.eventId} LIMIT 1`;
    expect(row[0]?.triggers_notification).toBe(false);
  });
});
