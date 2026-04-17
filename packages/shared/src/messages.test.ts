import { describe, expect, it } from 'vitest';
import type { Event } from './events';
import { canWithdraw, capUnreadCount, eventPreview } from './messages';

function makeEvent(overrides: Partial<Event> & { type: Event['type'] }): Event {
  const base: Event = {
    id: 'evt_test',
    event_seq: 1,
    conversation_id: 'conv_test',
    type: overrides.type,
    actor: {
      actor_id: 'usr_test',
      handle: '@test',
      display_name: 'Test',
      type: 'human',
    },
    created_at: new Date().toISOString(),
    payload: {},
    in_reply_to_event_id: null,
    triggers_notification: true,
  };
  return { ...base, ...overrides };
}

describe('canWithdraw', () => {
  it('allows withdrawal within 2 minutes', () => {
    const now = new Date('2026-04-17T10:00:00Z');
    const event = makeEvent({
      type: 'message.text',
      created_at: new Date('2026-04-17T09:59:00Z').toISOString(),
    });
    expect(canWithdraw(event, now)).toBe(true);
  });

  it('rejects withdrawal after 2 minutes', () => {
    const now = new Date('2026-04-17T10:00:00Z');
    const event = makeEvent({
      type: 'message.text',
      created_at: new Date('2026-04-17T09:57:00Z').toISOString(),
    });
    expect(canWithdraw(event, now)).toBe(false);
  });

  it('rejects withdrawal of already-withdrawn message', () => {
    const event = makeEvent({
      type: 'message.text',
      withdrawn_at: new Date().toISOString(),
    });
    expect(canWithdraw(event, new Date())).toBe(false);
  });

  it('rejects non-message event types', () => {
    const event = makeEvent({ type: 'agent.silent' });
    expect(canWithdraw(event, new Date())).toBe(false);
  });
});

describe('eventPreview', () => {
  it('previews text messages with truncation', () => {
    const event = makeEvent({
      type: 'message.text',
      payload: { content: 'hello world' },
    });
    expect(eventPreview(event)).toBe('hello world');
  });

  it('truncates long text to 80 chars', () => {
    const event = makeEvent({
      type: 'message.text',
      payload: { content: 'a'.repeat(100) },
    });
    expect(eventPreview(event)).toHaveLength(80);
    expect(eventPreview(event).endsWith('…')).toBe(true);
  });

  it('returns [image] for images', () => {
    const event = makeEvent({
      type: 'message.image',
      payload: {
        image_url: 'https://example.com/a.png',
        thumbnail_url: 'https://example.com/a-thumb.png',
        width: 100,
        height: 100,
      },
    });
    expect(eventPreview(event)).toBe('[image]');
  });

  it('includes filename for file messages', () => {
    const event = makeEvent({
      type: 'message.file',
      payload: {
        file_url: 'https://example.com/a.pdf',
        filename: 'report.pdf',
        mime_type: 'application/pdf',
        size_bytes: 1000,
      },
    });
    expect(eventPreview(event)).toBe('[file: report.pdf]');
  });

  it('shows [silent] for agent.silent', () => {
    const event = makeEvent({ type: 'agent.silent' });
    expect(eventPreview(event)).toBe('[silent]');
  });

  it('shows [message withdrawn] when withdrawn', () => {
    const event = makeEvent({
      type: 'message.text',
      payload: { content: 'bad' },
      withdrawn_at: new Date().toISOString(),
    });
    expect(eventPreview(event)).toBe('[message withdrawn]');
  });
});

describe('capUnreadCount', () => {
  it('returns "" for 0', () => {
    expect(capUnreadCount(0, 99)).toBe('');
  });
  it('returns number for within cap', () => {
    expect(capUnreadCount(5, 99)).toBe('5');
    expect(capUnreadCount(99, 99)).toBe('99');
  });
  it('returns "99+" for over cap', () => {
    expect(capUnreadCount(100, 99)).toBe('99+');
    expect(capUnreadCount(9999, 99)).toBe('99+');
  });
});
