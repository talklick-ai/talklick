import type { Event } from '@talklick/shared';
import { formatRelative } from 'date-fns';
import { Bot } from 'lucide-react';
import type { ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

interface Props {
  event: Event;
  isMine?: boolean;
}

export function MessageBubble({ event, isMine = false }: Props) {
  const isAgent = event.actor.type === 'agent';

  // Withdrawn messages are rendered as a centered system event
  if (event.withdrawn_at) {
    return (
      <div className="flex justify-center py-1">
        <span className="text-xs text-muted-foreground">
          {event.actor.display_name} withdrew a message
        </span>
      </div>
    );
  }

  return (
    <div className={cn('flex gap-3', isMine && 'flex-row-reverse')}>
      <Avatar className={cn(isAgent && 'rounded-lg')}>
        <AvatarFallback className={cn(isAgent && 'rounded-lg bg-primary/10')}>
          {isAgent ? (
            <Bot className="h-4 w-4" />
          ) : (
            event.actor.display_name.slice(0, 1).toUpperCase()
          )}
        </AvatarFallback>
      </Avatar>
      <div className={cn('flex min-w-0 max-w-[70%] flex-col gap-1', isMine && 'items-end')}>
        <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{event.actor.display_name}</span>
          <span>{formatRelative(new Date(event.created_at), new Date())}</span>
        </div>
        <div
          className={cn(
            'rounded-lg px-3 py-2 text-sm',
            isMine ? 'bg-primary text-primary-foreground' : 'bg-muted',
          )}
        >
          {renderContent(event)}
          {event.streaming_state === 'streaming' && (
            <span className="ml-1 text-xs opacity-70">…</span>
          )}
        </div>
      </div>
    </div>
  );
}

function renderContent(event: Event): ReactNode {
  const payload = event.payload as Record<string, unknown>;
  switch (event.type) {
    case 'message.text':
    case 'message.system_directive':
      return <>{String(payload.content ?? '')}</>;
    case 'message.image':
      return (
        <img
          src={String(payload.image_url)}
          alt={String(payload.caption ?? '')}
          className="max-h-80 rounded"
        />
      );
    case 'message.file':
      return <>📎 {String(payload.filename ?? 'file')}</>;
    case 'message.link_preview':
      return <>🔗 {String(payload.title ?? payload.url)}</>;
    case 'message.contact_card':
      return <>👤 {String(payload.display_name_snapshot ?? '')}</>;
    default:
      return null;
  }
}
