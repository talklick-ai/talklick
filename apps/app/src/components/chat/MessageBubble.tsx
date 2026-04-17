import type { Event } from '@talklick/shared';
import { format, isToday } from 'date-fns';
import { Bot } from 'lucide-react';
import type { ReactNode } from 'react';
import { Avatar, AvatarFallback, initialsOf } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

interface Props {
  event: Event;
  isMine?: boolean;
}

export function MessageBubble({ event, isMine = false }: Props) {
  const isAgent = event.actor.type === 'agent';

  if (event.withdrawn_at) {
    return (
      <div className="flex justify-center py-1.5">
        <span className="rounded-full bg-muted/60 px-2.5 py-0.5 text-[11px] text-muted-foreground">
          {event.actor.display_name} withdrew a message
        </span>
      </div>
    );
  }

  return (
    <div className={cn('flex gap-3', isMine && 'flex-row-reverse')}>
      <Avatar size="sm" className={cn('mt-1', isAgent && 'rounded-lg')}>
        <AvatarFallback seed={event.actor.handle ?? event.actor.display_name}>
          {isAgent ? <Bot className="h-3.5 w-3.5" /> : initialsOf(event.actor.display_name)}
        </AvatarFallback>
      </Avatar>
      <div className={cn('flex min-w-0 max-w-[68%] flex-col gap-1', isMine && 'items-end')}>
        <div className="tabular flex items-baseline gap-2 px-1 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/85">{event.actor.display_name}</span>
          <span>{formatTimeShort(event.created_at)}</span>
        </div>
        <div
          className={cn(
            'whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-xs',
            isMine
              ? 'rounded-tr-sm bg-primary text-primary-foreground'
              : 'rounded-tl-sm bg-card text-card-foreground border',
            event.type === 'message.system_directive' &&
              'border border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100',
          )}
        >
          {renderContent(event)}
          {event.streaming_state === 'streaming' && (
            <span
              role="status"
              aria-label="streaming"
              className="ml-1 inline-block animate-pulse text-xs opacity-70"
            >
              ●
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return isToday(d) ? format(d, 'HH:mm') : format(d, 'MMM d, HH:mm');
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
          className="max-h-80 rounded-lg"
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
