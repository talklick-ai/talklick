import { describe, expect, it } from 'vitest';
import { EventType, isNotifyingEvent, MessageTextPayload, SendMessageInputSchema } from './events';

describe('events', () => {
  it('isNotifyingEvent true for message.*', () => {
    expect(isNotifyingEvent('message.text')).toBe(true);
    expect(isNotifyingEvent('message.image')).toBe(true);
    expect(isNotifyingEvent('message.contact_card')).toBe(true);
  });

  it('isNotifyingEvent false for non-message events', () => {
    expect(isNotifyingEvent('member.joined')).toBe(false);
    expect(isNotifyingEvent('message.withdrawn')).toBe(false);
    expect(isNotifyingEvent('agent.paused_by_owner')).toBe(false);
  });

  it('EventType enum includes all required types', () => {
    const values = EventType.options;
    expect(values).toContain('message.text');
    expect(values).toContain('message.withdrawn');
    expect(values).toContain('friendship.established');
    expect(values).toContain('agent.paused_by_owner');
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
