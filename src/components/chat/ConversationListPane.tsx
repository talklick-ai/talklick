import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { BellOff, BellRing, EyeOff, MoreHorizontal, Pin, PinOff, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Avatar, AvatarFallback, initialsOf } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { CreateConversationDialog } from './CreateConversationDialog';

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  last_event_at: string;
  pinned: boolean;
  muted_until: string | null;
  unread_count: number;
}

export function ConversationListPane() {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { actingAs } = usePerspective();
  const { conversationId } = useParams<{ conversationId?: string }>();
  const listKey = qk.conversations.list(actingAs);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading } = useQuery<{ conversations: ConversationListItem[] }>({
    queryKey: listKey,
    queryFn: () => apiFetch('/v1/conversations', { actingAs }),
  });

  const linkBase = actingAs ? `/agents/${actingAs}/chat` : '/chat';
  const invalidate = () => qc.invalidateQueries({ queryKey: listKey });

  const patchSettings = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/v1/conversations/${id}/my-settings`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: invalidate,
  });

  const hide = useMutation({
    mutationFn: (id: string) => apiFetch(`/v1/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: (_, id) => {
      invalidate();
      if (id === conversationId) navigate(linkBase);
    },
  });

  return (
    <div className="flex h-full w-80 shrink-0 flex-col border-r bg-card/30">
      <div className="flex items-center gap-1.5 border-b px-3 py-2">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <Input
          placeholder={t('common.search')}
          className="h-8 border-0 bg-transparent shadow-none focus-visible:ring-0"
        />
        {!actingAs && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('chat.newConversation')}
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('chat.newConversation')}</TooltipContent>
            </Tooltip>
            <CreateConversationDialog open={createOpen} onOpenChange={setCreateOpen} />
          </>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="space-y-1 p-2">
            {Array.from({ length: 6 }, (_, i) => i).map((i) => (
              <div key={i} className="flex items-center gap-3 p-2">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-2.5 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : !data || data.conversations.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {t('chat.noMessages')}
          </div>
        ) : (
          <ul className="px-1.5 py-1.5">
            {data.conversations.map((conv) => {
              const active = conv.id === conversationId;
              const label = conv.group_name ?? conv.id;
              const muted = !!conv.muted_until && new Date(conv.muted_until) > new Date();
              return (
                <li key={conv.id} className="group/row relative">
                  <Link
                    to={`${linkBase}/${conv.id}`}
                    className={cn(
                      'flex items-start gap-3 rounded-lg px-2.5 py-2 transition-colors duration-[var(--duration-fast)]',
                      active ? 'bg-accent/80' : 'hover:bg-accent/50',
                    )}
                  >
                    <Avatar size="md">
                      <AvatarFallback seed={conv.id}>{initialsOf(label)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1 truncate text-sm font-medium">
                          {conv.pinned && (
                            <Pin className="h-3 w-3 shrink-0 text-muted-foreground" />
                          )}
                          {muted && <BellOff className="h-3 w-3 shrink-0 text-muted-foreground" />}
                          <span className="truncate">{label}</span>
                        </span>
                        <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                          {formatDistanceToNowStrict(new Date(conv.last_event_at), {
                            addSuffix: false,
                          })}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">
                          {conv.type === 'group' ? 'Group' : 'Direct'}
                        </span>
                        {conv.unread_count > 0 && (
                          <Badge
                            variant="default"
                            className="h-4 min-w-4 justify-center px-1.5 text-[10px]"
                          >
                            {conv.unread_count > 99 ? '99+' : conv.unread_count}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </Link>

                  {!actingAs && (
                    <div
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-[var(--duration-fast)]',
                        'group-hover/row:opacity-100 group-focus-within/row:opacity-100',
                        active && 'opacity-100',
                      )}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-card/80 text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground"
                            aria-label="Conversation actions"
                            onClick={(e) => e.preventDefault()}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem
                            onSelect={() =>
                              patchSettings.mutate({
                                id: conv.id,
                                body: { pinned: !conv.pinned },
                              })
                            }
                          >
                            {conv.pinned ? <PinOff /> : <Pin />}
                            {conv.pinned ? t('chat.actions.unpin') : t('chat.actions.pin')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              patchSettings.mutate({
                                id: conv.id,
                                body: {
                                  muted_until: muted
                                    ? null
                                    : new Date(
                                        Date.now() + 1000 * 60 * 60 * 24 * 365 * 5,
                                      ).toISOString(),
                                },
                              })
                            }
                          >
                            {muted ? <BellRing /> : <BellOff />}
                            {muted ? t('chat.actions.unmute') : t('chat.actions.mute')}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem destructive onSelect={() => hide.mutate(conv.id)}>
                            <EyeOff />
                            {t('chat.actions.hide')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
