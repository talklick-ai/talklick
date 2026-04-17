// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { Event } from '@talklick/shared';
import { MessageBubble } from './MessageBubble';

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'evt_1',
    event_seq: 1,
    conversation_id: 'conv_1',
    type: 'message.text',
    actor: {
      actor_id: 'usr_1',
      handle: '@alice',
      display_name: 'Alice',
      type: 'human',
    },
    created_at: new Date().toISOString(),
    payload: { content: 'hello' },
    in_reply_to_event_id: null,
    triggers_notification: true,
    ...overrides,
  };
}

describe('MessageBubble', () => {
  it('renders text content', () => {
    render(<MessageBubble event={makeEvent()} />);
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('renders [image] placeholder for image messages without real URL', () => {
    const event = makeEvent({
      type: 'message.image',
      payload: {
        image_url: 'https://example.com/a.png',
        thumbnail_url: 'https://example.com/a-thumb.png',
        width: 100,
        height: 100,
        caption: 'pic',
      },
    });
    render(<MessageBubble event={event} />);
    expect(screen.getByAltText('pic')).toBeInTheDocument();
  });

  it('shows withdrawn-message placeholder when withdrawn_at is set', () => {
    const event = makeEvent({
      withdrawn_at: new Date().toISOString(),
    });
    render(<MessageBubble event={event} />);
    expect(screen.getByText(/withdrew a message/i)).toBeInTheDocument();
  });
});
