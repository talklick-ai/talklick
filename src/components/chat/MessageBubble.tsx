import type { Event, ReactionType } from '@shared';
import { MESSAGE_WITHDRAW_WINDOW_SEC } from '@shared';
import { format, isToday } from 'date-fns';
import { MoreHorizontal, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { ActorCard } from '@/components/actor/ActorCard';
import { Avatar, AvatarFallback, initialOf } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useOptimisticMutation } from '@/lib/optimistic';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { agentKindFor, useOwnedAgentIds } from '@/lib/use-owned-agents';
import { cn } from '@/lib/utils';

/** Event-list cache shape. Kept narrow — we only write the fields we touch. */
type EventsCache = { events: Event[] };

interface Props {
  event: Event;
  isMine?: boolean;
}

export function MessageBubble({ event, isMine = false }: Props) {
  const t = useT();
  const { actingAs } = usePerspective();
  const owned = useOwnedAgentIds();
  const ageSec = (Date.now() - new Date(event.created_at).getTime()) / 1000;
  const canWithdraw = isMine && !event.withdrawn_at && ageSec <= MESSAGE_WITHDRAW_WINDOW_SEC;

  // Reactions: flip the bubble's like/dislike count on click. The server
  // may normalise (e.g. toggling off an existing reaction), so onSettled
  // invalidates to sync with authoritative counts. In the happy path the
  // user sees the bump instantly and the revalidation is a no-op.
  const react = useOptimisticMutation<unknown, ReactionType, EventsCache>({
    mutationFn: (type) =>
      apiFetch(`/v1/events/${event.id}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ type }),
      }),
    queryKey: qk.events.list(event.conversation_id),
    update: (prev, type) => bumpReactionLocally(prev, event.id, type, 1),
  });

  // Withdraw: flips `withdrawn_at` locally so MessageBubble's early-return
  // "X withdrew a message" pill renders the moment the user clicks. The
  // server-side invalidate just confirms.
  const withdraw = useOptimisticMutation<unknown, void, EventsCache>({
    mutationFn: () => apiFetch(`/v1/events/${event.id}`, { method: 'DELETE' }),
    queryKey: qk.events.list(event.conversation_id),
    update: (prev) => markWithdrawnLocally(prev, event.id),
  });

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
    <div className={cn('group flex gap-3', isMine && 'flex-row-reverse')}>
      <ActorCard actorId={event.actor.actor_id} align={isMine ? 'end' : 'start'}>
        <button
          type="button"
          className="mt-1 shrink-0 rounded-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={event.actor.display_name}
        >
          <Avatar
            size="md"
            className="cursor-pointer"
            agent={agentKindFor(event.actor.type, event.actor.actor_id, owned)}
            deleted={!!event.actor.deleted_at}
          >
            <AvatarFallback seed={event.actor.actor_id}>
              {initialOf(event.actor.display_name)}
            </AvatarFallback>
          </Avatar>
        </button>
      </ActorCard>
      <div className={cn('flex min-w-0 max-w-[68%] flex-col gap-1', isMine && 'items-end')}>
        <div className="tabular flex items-baseline gap-2 px-1 text-[11px] text-muted-foreground">
          <span
            className={cn(
              'font-medium',
              event.actor.deleted_at ? 'italic text-muted-foreground/70' : 'text-foreground/85',
            )}
          >
            {event.actor.display_name}
          </span>
          <span>{formatTimeShort(event.created_at)}</span>
        </div>
        <div
          className={cn(
            'relative whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-xs',
            isMine
              ? 'rounded-tr-sm bg-primary text-primary-foreground'
              : 'rounded-tl-sm border bg-card text-card-foreground',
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

          {/* Hover toolbar — sits absolutely so it doesn't disturb the bubble layout. */}
          {!actingAs && (
            <div
              className={cn(
                'absolute -top-3 z-10 flex items-center gap-0.5 rounded-md border bg-popover/95 p-0.5 opacity-0 shadow-sm backdrop-blur transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100 focus-within:opacity-100',
                isMine ? '-left-2' : '-right-2',
              )}
            >
              <ReactionButton
                type="like"
                Icon={ThumbsUp}
                onClick={() => react.mutate('like')}
                disabled={react.isPending}
                tooltip={t('chat.reactions.like')}
              />
              <ReactionButton
                type="dislike"
                Icon={ThumbsDown}
                onClick={() => react.mutate('dislike')}
                disabled={react.isPending}
                tooltip={t('chat.reactions.dislike')}
              />
              {canWithdraw && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                      aria-label="More"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align={isMine ? 'end' : 'start'}>
                    <DropdownMenuItem destructive onSelect={() => withdraw.mutate()}>
                      <Trash2 />
                      {t('chat.withdrawAction')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <div className="px-2.5 pb-1 pt-0.5 text-[11px] text-muted-foreground">
                      {t('chat.withdrawHint', {
                        sec: Math.max(0, Math.ceil(MESSAGE_WITHDRAW_WINDOW_SEC - ageSec)),
                      })}
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>

        {/* Reactions strip — collapses when both counts are zero. */}
        <ReactionsStrip event={event} />
      </div>
    </div>
  );
}

function ReactionButton({
  type,
  Icon,
  onClick,
  disabled,
  tooltip,
}: {
  type: ReactionType;
  Icon: typeof ThumbsUp;
  onClick: () => void;
  disabled?: boolean;
  tooltip: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={`react ${type}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function ReactionsStrip({ event }: { event: Event }) {
  const counts = event.reaction_counts;
  const like = counts?.like ?? 0;
  const dislike = counts?.dislike ?? 0;
  if (like === 0 && dislike === 0) return null;
  return (
    <div className="flex gap-1 px-1">
      {like > 0 && (
        <span className="tabular inline-flex items-center gap-1 rounded-full border bg-card/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          <ThumbsUp className="h-3 w-3" />
          {like}
        </span>
      )}
      {dislike > 0 && (
        <span className="tabular inline-flex items-center gap-1 rounded-full border bg-card/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          <ThumbsDown className="h-3 w-3" />
          {dislike}
        </span>
      )}
    </div>
  );
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return isToday(d) ? format(d, 'HH:mm') : format(d, 'MMM d, HH:mm');
}

/** Cache updater: increment `reaction_counts[type]` on the matching event.
 *  We don't know if the same user was already reacting (server would
 *  toggle in that case), so the count is a best-effort optimistic bump
 *  — `onSettled` revalidates to correct any drift. */
function bumpReactionLocally(
  prev: EventsCache | undefined,
  eventId: string,
  type: ReactionType,
  delta: number,
): EventsCache | undefined {
  if (!prev) return prev;
  return {
    ...prev,
    events: prev.events.map((e) => {
      if (e.id !== eventId) return e;
      const counts = e.reaction_counts ?? { like: 0, dislike: 0 };
      return {
        ...e,
        reaction_counts: { ...counts, [type]: Math.max(0, counts[type] + delta) },
      };
    }),
  };
}

/** Cache updater: stamp `withdrawn_at` on the matching event so the
 *  "X withdrew a message" pill renders immediately. */
function markWithdrawnLocally(
  prev: EventsCache | undefined,
  eventId: string,
): EventsCache | undefined {
  if (!prev) return prev;
  return {
    ...prev,
    events: prev.events.map((e) =>
      e.id === eventId ? { ...e, withdrawn_at: new Date().toISOString() } : e,
    ),
  };
}

function renderContent(event: Event): ReactNode {
  const payload = event.payload as Record<string, unknown>;
  switch (event.type) {
    case 'message.text':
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
