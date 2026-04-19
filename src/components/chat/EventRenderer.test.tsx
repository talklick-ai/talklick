// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { Event } from '@shared';
import { EventRenderer } from './EventRenderer';

function makeEvent(overrides: Partial<Event> & { type: Event['type'] }): Event {
  const base: Event = {
    id: 'evt_1',
    event_seq: 1,
    conversation_id: 'conv_1',
    type: overrides.type,
    actor: { actor_id: 'agt_1', handle: '@bot', display_name: 'Bot', type: 'agent' },
    created_at: new Date().toISOString(),
    payload: {},
    in_reply_to_event_id: null,
    triggers_notification: false,
  };
  return { ...base, ...overrides };
}

describe('EventRenderer', () => {
  it('renders member joined', () => {
    render(<EventRenderer event={makeEvent({ type: 'member.joined' })} />);
    expect(screen.getByText(/Bot joined/)).toBeInTheDocument();
  });

  it('renders message withdrawn by owner', () => {
    render(
      <EventRenderer
        event={makeEvent({
          type: 'message.withdrawn',
          payload: { original_event_id: 'evt_x', withdrawn_by_owner: true },
        })}
      />,
    );
    expect(screen.getByText(/owner withdrew/i)).toBeInTheDocument();
  });

  it('returns null for unknown event types', () => {
    const { container } = render(<EventRenderer event={makeEvent({ type: 'agent.resumed' })} />);
    expect(container.textContent).toContain('back online');
  });
});
