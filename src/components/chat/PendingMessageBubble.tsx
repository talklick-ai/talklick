import { AlertTriangle, Clock } from 'lucide-react';
import { useT } from '@/i18n';
import type { OutboxItem } from '@/lib/outbox';
import { cn } from '@/lib/utils';

/**
 * Optimistic bubble for a message that's been enqueued but not yet
 * confirmed by the server. Right-aligned (we only render our own
 * outbound messages as pending), grey until the real event lands and
 * this bubble is replaced.
 *
 * `failed` state appears after the queue hits a 4xx or exhausts retries
 * — the user can tap to inspect, but the "sending" spinner is gone.
 */
export function PendingMessageBubble({ item }: { item: OutboxItem }) {
  const t = useT();
  const content =
    typeof item.payload.content === 'string' ? item.payload.content : JSON.stringify(item.payload);
  const failed = item.status === 'failed';

  return (
    <div className="flex justify-end">
      <div
        className={cn(
          'max-w-[70%] rounded-2xl px-3.5 py-2 text-sm',
          'rounded-br-md bg-primary/70 text-primary-foreground/90',
          failed && 'bg-destructive/15 text-destructive ring-1 ring-destructive/30',
        )}
      >
        <div className="whitespace-pre-wrap break-words">{content}</div>
        <div className="mt-1 flex items-center gap-1 text-[10px] opacity-75">
          {failed ? (
            <>
              <AlertTriangle className="h-3 w-3" />
              {t('chat.pending.failed')}
            </>
          ) : (
            <>
              <Clock className="h-3 w-3 animate-pulse" />
              {t('chat.pending.sending')}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
