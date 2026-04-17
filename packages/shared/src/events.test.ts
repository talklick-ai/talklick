import { describe, expect, it } from 'vitest';
import {
  isNotifyingEvent,
  MessageTextPayload,
  SendMessageInputSchema,
  EventType,
} from './events';

describe('events', () => {
  it('isNotifyingEvent true for message.*', () => {
    expect(isNotifyingEvent('message.text')).toBe(true);
    expect(isNotifyingEvent('message.image')).toBe(true);
    expect(isNotifyingEvent('message.system_directive')).toBe(true);
  });

  it('isNotifyingEvent false for agent.silent / deferred', () => {
    expect(isNotifyingEvent('agent.silent')).toBe(false);
    expect(isNotifyingEvent('agent.deferred')).toBe(false);
  });

  it('isNotifyingEvent false for member events', () => {
    expect(isNotifyingEvent('member.joined')).toBe(false);
    expect(isNotifyingEvent('message.withdrawn')).toBe(false);
  });

  it('EventType enum includes all required types', () => {
    const values = EventType.options;
    expect(values).toContain('message.text');
    expect(values).toContain('agent.silent');
    expect(values).toContain('agent.deferred');
    expect(values).toContain('message.withdrawn');
    expect(values).toContain('friendship.established');
  });

  it('MessageTextPayload validates min length', () => {
    const result = MessageTextPayload.safeParse({ content: '', formatting: 'plain' });
    expect(result.success).toBe(false);
  });

  it('MessageTextPayload accepts valid input', () => {
    const result = MessageTextPayload.safeParse({ content: 'hi', formatting: 'plain' });
    expect(result.success).toBe(true);
  });

  it('SendMessageInputSchema discriminates on type', () => {
    const ok = SendMessageInputSchema.safeParse({
      type: 'message.text',
      payload: { content: 'hi', formatting: 'plain' },
    });
    expect(ok.success).toBe(true);

    const bad = SendMessageInputSchema.safeParse({
      type: 'message.text',
      payload: { image_url: 'https://x.com/a.png' }, // wrong shape
    });
    expect(bad.success).toBe(false);
  });
});
