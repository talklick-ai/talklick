// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { Event } from '@talklick/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n';
import { MessageBubble } from './MessageBubble';

function Providers({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter>
      <I18nProvider>
        <QueryClientProvider client={qc}>
          <TooltipProvider>{children}</TooltipProvider>
        </QueryClientProvider>
      </I18nProvider>
    </MemoryRouter>
  );
}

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
    render(
      <Providers>
        <MessageBubble event={makeEvent()} />
      </Providers>,
    );
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('renders image messages with caption alt text', () => {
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
    render(
      <Providers>
        <MessageBubble event={event} />
      </Providers>,
    );
    expect(screen.getByAltText('pic')).toBeInTheDocument();
  });

  it('shows withdrawn-message placeholder when withdrawn_at is set', () => {
    const event = makeEvent({
      withdrawn_at: new Date().toISOString(),
    });
    render(
      <Providers>
        <MessageBubble event={event} />
      </Providers>,
    );
    expect(screen.getByText(/withdrew a message/i)).toBeInTheDocument();
  });
});
