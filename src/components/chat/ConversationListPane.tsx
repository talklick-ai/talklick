import type { MeResponse } from '@shared';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import {
  Ban,
  BellOff,
  BellRing,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ActorCard } from '@/components/actor/ActorCard';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage, initialOf } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { GroupMosaicAvatar } from '@/components/ui/group-mosaic-avatar';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { conversationPreview, pendingPreview } from '@/lib/message-preview';
import { useOptimisticMutation } from '@/lib/optimistic';
import type { OutboxItem } from '@/lib/outbox';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { useOutboxItems } from '@/lib/use-outbox';
import { agentKindFor, useOwnedAgentIds } from '@/lib/use-owned-agents';
import { cn } from '@/lib/utils';
import { CreateConversationDialog } from './CreateConversationDialog';

interface PeerSummary {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  deleted_at: string | null;
}

interface MemberAvatar {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  deleted_at: string | null;
}

interface LastEventSummary {
  type: string;
  payload: unknown;
  actor_id: string;
  actor_name: string;
  actor_type: 'human' | 'agent';
  actor_deleted_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
}

interface ConversationListItem {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  group_avatar_url: string | null;
  last_event_at: string;
  pinned: boolean;
  muted_until: string | null;
  unread_count: number;
  /** Caller's role. Owner-only actions (dissolve) gate on this. */
  my_role: 'owner' | 'admin' | 'member';
  /** Other participant — set only for `type === 'direct'`. */
  peer: PeerSummary | null;
  /** First 9 members (by joined_at) — powers the mosaic group avatar. */
  member_avatars: MemberAvatar[] | null;
  /** Most recent event — powers the WeChat-style row preview. Null for a
   *  freshly-created conversation with no events yet. */
  last_event: LastEventSummary | null;
  /** Server-derived display label; safe to use as-is. */
  title: string;
}

export function ConversationListPane() {
  const t = useT();
  const navigate = useNavigate();
  const { actingAs } = usePerspective();
  const { conversationId } = useParams<{ conversationId?: string }>();
  const listKey = qk.conversations.list(actingAs);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading } = useQuery<{ conversations: ConversationListItem[] }>({
    queryKey: listKey,
    queryFn: () => apiFetch('/v1/conversations', { actingAs }),
  });

  // Current actor id — needed to prefix own messages with "You: " in the
  // preview. In primary perspective we read it from /v1/me; in secondary the
  // perspective hook already knows which agent we're acting as.
  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
    enabled: !actingAs,
  });
  const myActorId = actingAs ?? me?.id ?? null;

  // Pending outbox items (all conversations) — indexed by conversation id so
  // a just-sent message shows in its row instantly. "发出即显示" — the server
  // round-trip is invisible; the row jumps to the top the moment you press
  // send, same as every modern messenger.
  const outboxByConv = useOutboxByConversation();

  const linkBase = actingAs ? `/agents/${actingAs}/chat` : '/chat';
  // Dissolving is irreversible — we gate it behind an AlertDialog driven by
  // this controlled id (null = closed, conv_id = that conversation's confirm
  // dialog is open). Sibling-of-menu rendering keeps Radix's focus trap happy.
  const [dissolveTargetId, setDissolveTargetId] = useState<string | null>(null);

  // Pin / mute / nickname / remark — flip the list row locally so the menu
  // click feels instant. The variables carry the target conversation id +
  // body diff; the updater merges that diff into the matching row.
  const patchSettings = useOptimisticMutation<
    unknown,
    { id: string; body: Record<string, unknown> },
    { conversations: ConversationListItem[] }
  >({
    mutationFn: ({ id, body }) =>
      apiFetch(`/v1/conversations/${id}/my-settings`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    queryKey: listKey,
    update: (prev, { id, body }) =>
      prev && {
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === id ? applySettingsDiff(c, body) : c,
        ),
      },
  });

  // "Delete chat" — drop the row immediately, then confirm server-side.
  // If the user was viewing that conversation, navigate away so they don't
  // stare at a ghost pane while the request is in flight.
  const hide = useOptimisticMutation<unknown, string, { conversations: ConversationListItem[] }>({
    mutationFn: (id) => apiFetch(`/v1/conversations/${id}`, { method: 'DELETE' }),
    queryKey: listKey,
    update: (prev, id) =>
      prev && { ...prev, conversations: prev.conversations.filter((c) => c.id !== id) },
    onSuccess: (_data, id) => {
      if (id === conversationId) navigate(linkBase);
    },
  });

  // Dissolve group — same UX as delete-from-list: row vanishes instantly,
  // navigation follows. Server handles the cascade (410 GONE on all writes
  // from other members; their lists drop on next refetch).
  const dissolve = useOptimisticMutation<
    unknown,
    string,
    { conversations: ConversationListItem[] }
  >({
    mutationFn: (id) =>
      apiFetch(`/v1/conversations/${id}/dissolve`, { method: 'POST', body: JSON.stringify({}) }),
    queryKey: listKey,
    update: (prev, id) =>
      prev && { ...prev, conversations: prev.conversations.filter((c) => c.id !== id) },
    onSuccess: (_data, id) => {
      setDissolveTargetId(null);
      if (id === conversationId) navigate(linkBase);
    },
  });

  return (
    <div className="flex h-full w-full flex-col bg-card/30">
      {/* h-14 matches the rail's LogoHeader and the chat's title bar — so the
          three column header dividers sit on one continuous horizontal line. */}
      <div className="flex h-14 shrink-0 items-center gap-1.5 border-b px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <Input
          placeholder={t('common.search')}
          className="h-9 border-0 bg-transparent shadow-none focus-visible:ring-0"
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
                <Skeleton className="h-10 w-10 rounded-[12px]" />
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
            {sortWithPending(data.conversations, outboxByConv).map((conv) => {
              const active = conv.id === conversationId;
              const muted = !!conv.muted_until && new Date(conv.muted_until) > new Date();
              const canDissolve = conv.type === 'group' && conv.my_role === 'owner';
              // Direct-peer retirement: fade the whole row's text so a
              // scan of the list surfaces "this contact is gone" without
              // touching the historical display name or preview content.
              const peerRetired = conv.type === 'direct' && !!conv.peer?.deleted_at;
              const pending = outboxByConv.get(conv.id);
              const preview = pending
                ? pendingPreview(pending.type, pending.payload)
                : conv.last_event
                  ? conversationPreview({
                      type: conv.last_event.type,
                      payload: conv.last_event.payload,
                      actorId: conv.last_event.actor_id,
                      actorName: conv.last_event.actor_name,
                      withdrawn: !!conv.last_event.withdrawn_at,
                      myActorId,
                      isGroup: conv.type === 'group',
                    })
                  : '';
              const rowTime = pending
                ? new Date(pending.created_at).toISOString()
                : conv.last_event_at;
              return (
                <li key={conv.id} className="group/row relative">
                  <Link
                    to={`${linkBase}/${conv.id}`}
                    className={cn(
                      'flex items-start gap-3 rounded-lg px-2.5 py-2 transition-colors duration-[var(--duration-fast)]',
                      active ? 'bg-accent/80' : 'hover:bg-accent/50',
                    )}
                  >
                    <ConversationAvatar conv={conv} />
                    <div className={cn('min-w-0 flex-1', peerRetired && 'text-muted-foreground')}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={cn(
                            'flex min-w-0 items-center gap-1 truncate text-sm font-medium',
                            peerRetired && 'italic',
                          )}
                        >
                          {conv.pinned && (
                            <Pin className="h-3 w-3 shrink-0 text-muted-foreground" />
                          )}
                          {muted && <BellOff className="h-3 w-3 shrink-0 text-muted-foreground" />}
                          <span className="truncate">{conv.title}</span>
                        </span>
                        <span className="tabular shrink-0 text-[11px] text-muted-foreground">
                          {formatDistanceToNowStrict(new Date(rowTime), {
                            addSuffix: false,
                          })}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'truncate text-xs text-muted-foreground',
                            !preview && 'italic opacity-60',
                          )}
                        >
                          {preview || t('chat.noMessages')}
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

                  {!actingAs && !active && (
                    <div
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-[var(--duration-fast)]',
                        'group-hover/row:opacity-100 group-focus-within/row:opacity-100',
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
                            <Trash2 />
                            {t('chat.actions.delete')}
                          </DropdownMenuItem>
                          {canDissolve && (
                            <DropdownMenuItem
                              destructive
                              onSelect={(e) => {
                                // Defer to the AlertDialog — the click here
                                // must not immediately fire the mutation.
                                e.preventDefault();
                                setDissolveTargetId(conv.id);
                              }}
                            >
                              <Ban />
                              {t('chat.actions.dissolve')}
                            </DropdownMenuItem>
                          )}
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

      <AlertDialog
        open={dissolveTargetId !== null}
        onOpenChange={(next) => !next && setDissolveTargetId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('chat.actions.dissolve')}</AlertDialogTitle>
            <AlertDialogDescription>{t('chat.dissolveConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => dissolveTargetId && dissolve.mutate(dissolveTargetId)}
              disabled={dissolve.isPending}
            >
              {dissolve.isPending ? t('common.loading') : t('common.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Conversation-row avatar with the right shape per type:
 *   • direct → peer's avatar (or seeded gradient + single initial)
 *   • group with `group_avatar_url` → that image
 *   • group without → WeChat-style mosaic of first 9 members
 *   • group with no members yet → seeded gradient, conv id as seed
 */
function ConversationAvatar({ conv }: { conv: ConversationListItem }) {
  const owned = useOwnedAgentIds();
  if (conv.type === 'direct') {
    const seed = conv.peer?.actor_id ?? conv.id;
    const peerDeleted = !!conv.peer?.deleted_at;
    const peerKind = conv.peer
      ? agentKindFor(conv.peer.type, conv.peer.actor_id, owned)
      : undefined;
    const avatarNode = (
      <Avatar size="md" className="cursor-pointer" agent={peerKind} deleted={peerDeleted}>
        {conv.peer?.avatar_url && (
          <AvatarImage src={conv.peer.avatar_url} alt={conv.peer.display_name} />
        )}
        <AvatarFallback seed={seed}>{initialOf(conv.title)}</AvatarFallback>
      </Avatar>
    );
    // The ActorCard popover needs to open without navigating into the row's
    // `<Link>`. A bare `onClick={e => e.preventDefault()}` on a span trips
    // Biome's a11y rule; wrapping in a real `<button>` is the canonical fix —
    // Radix still clones `onClick` onto this node via `asChild`, so the
    // button only carries the preventDefault + keyboard semantics.
    return conv.peer ? (
      <ActorCard actorId={conv.peer.actor_id}>
        <button
          type="button"
          onClick={(e) => e.preventDefault()}
          className="inline-flex rounded-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={conv.peer.display_name}
        >
          {avatarNode}
        </button>
      </ActorCard>
    ) : (
      avatarNode
    );
  }
  if (conv.group_avatar_url) {
    return (
      <Avatar size="md">
        <AvatarImage src={conv.group_avatar_url} alt={conv.title} />
        <AvatarFallback seed={conv.id}>{initialOf(conv.title)}</AvatarFallback>
      </Avatar>
    );
  }
  if (conv.member_avatars && conv.member_avatars.length > 0) {
    return <GroupMosaicAvatar members={conv.member_avatars} size="md" />;
  }
  return (
    <Avatar size="md">
      <AvatarFallback seed={conv.id}>{initialOf(conv.title)}</AvatarFallback>
    </Avatar>
  );
}

/** Fold the outbox items into a `Map<conversation_id, latestPendingItem>`.
 *  Only the most recent pending item per conversation drives the preview —
 *  the list row can only render one line so we pick the freshest. */
function useOutboxByConversation(): Map<string, OutboxItem> {
  const items = useOutboxItems();
  const map = new Map<string, OutboxItem>();
  for (const item of items) {
    const existing = map.get(item.conversation_id);
    if (!existing || item.created_at > existing.created_at) {
      map.set(item.conversation_id, item);
    }
  }
  return map;
}

/** Server returns rows ordered by `last_event_at DESC`; when a pending
 *  outbox item exists we use `max(last_event_at, pending.created_at)` as
 *  the effective sort key so the row bubbles to the top the moment the user
 *  sends. Pinned rows still win — they sort above everything else. */
function sortWithPending(
  rows: ConversationListItem[],
  pending: Map<string, OutboxItem>,
): ConversationListItem[] {
  const timeOf = (row: ConversationListItem): number => {
    const server = new Date(row.last_event_at).getTime();
    const out = pending.get(row.id)?.created_at;
    return out && out > server ? out : server;
  };
  return [...rows].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return timeOf(b) - timeOf(a);
  });
}

/** Merge a PATCH /my-settings body diff into the cached list row. We only
 *  mirror fields the list actually renders (pinned + muted_until); other
 *  settings like `remark` and `group_nickname` affect the detail view only
 *  and ride the `onSettled` revalidation without an optimistic hop. */
function applySettingsDiff(
  row: ConversationListItem,
  body: Record<string, unknown>,
): ConversationListItem {
  const next: ConversationListItem = { ...row };
  if (typeof body.pinned === 'boolean') next.pinned = body.pinned;
  if ('muted_until' in body) {
    next.muted_until = (body.muted_until as string | null) ?? null;
  }
  return next;
}
