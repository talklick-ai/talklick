// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { EventRenderer } from './EventRenderer';
import type { Event } from '@talklick/shared';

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
  it('renders silent event', () => {
    render(<EventRenderer event={makeEvent({ type: 'agent.silent' })} />);
    expect(screen.getByText(/chose not to reply/i)).toBeInTheDocument();
  });

  it('renders deferred event with time', () => {
    const defer = new Date('2026-04-17T15:30:00Z').toISOString();
    render(
      <EventRenderer
        event={makeEvent({
          type: 'agent.deferred',
          payload: { defer_until: defer, in_response_to_event_id: 'evt_x' },
        })}
      />,
    );
    expect(screen.getByText(/will reply around/i)).toBeInTheDocument();
  });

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
    const { container } = render(
      <EventRenderer event={makeEvent({ type: 'agent.resumed' })} />,
    );
    expect(container.textContent).toContain('back online');
  });
});
