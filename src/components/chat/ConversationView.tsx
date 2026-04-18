import type { Event, MeResponse } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SkeletonMessages } from '@/components/ui/skeleton-patterns';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useConversationSocket } from '@/lib/conversation-socket';
import { enqueue as enqueueSend } from '@/lib/outbox';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { useOutboxItems } from '@/lib/use-outbox';
import { ChatInfoPanel } from './ChatInfoPanel';
import { Composer, type OutgoingMessage } from './Composer';
import { EventRenderer } from './EventRenderer';
import { MessageBubble } from './MessageBubble';
import { PendingMessageBubble } from './PendingMessageBubble';

/** Shape the view actually consumes — server may return more; we only
 *  declare what we read. Keeps the local contract minimal and lets
 *  TypeScript catch drift at the real call sites. */
interface MemberDetail {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  role: 'owner' | 'admin' | 'member';
  left_at: string | null;
  deleted_at: string | null;
}

interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  title: string;
  members: MemberDetail[];
  my_settings: {
    muted_until: string | null;
    pinned: boolean;
  };
}

/** Shape of the list query we optimistically mutate to clear the red dot
 *  the moment the view opens. Kept local so ConversationView doesn't reach
 *  into ConversationListPane's types. */
interface ConversationListCache {
  conversations: Array<{ id: string; unread_count: number }>;
}

/** Skip rendering events that have no meaningful content to show — e.g. a
 *  `message.text` whose `payload.content` is an empty string and that's
 *  *not* marked withdrawn (withdrawn events still render as a system pill
 *  via `MessageBubble`'s early return). Ghost-empty text events surface
 *  as a bare purple bubble with just a timestamp — this guard kills them. */
function isRenderableEvent(event: Event): boolean {
  if (event.withdrawn_at) return true;
  if (event.type === 'message.text') {
    const content = (event.payload as { content?: unknown } | null)?.content;
    return typeof content === 'string' && content.trim().length > 0;
  }
  return true;
}

export function ConversationView({ conversationId }: { conversationId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const { actingAs } = usePerspective();
  const [infoOpen, setInfoOpen] = useState(false);

  // We need "my" actor id to flag own messages — primary uses /me, secondary
  // uses the agent we're acting as.
  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
    enabled: !actingAs,
  });
  const myActorId = actingAs ?? me?.id ?? null;

  const { data: detail } = useQuery<ConversationDetail>({
    queryKey: qk.conversations.detail(actingAs, conversationId),
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}`, { actingAs }),
  });

  // Events are perspective-invariant — same events regardless of who's reading.
  // Cache is keyed by conversation only; both primary and secondary views read
  // the same entry.
  const { data: eventData, isLoading } = useQuery<{ events: Event[] }>({
    queryKey: qk.events.list(conversationId),
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}/events?limit=50`, { actingAs }),
  });

  // Real-time updates: WS invalidates the events query on every new event.
  useConversationSocket(conversationId);

  // Pending outbox items for this conversation, rendered inline after the
  // real events so the UI is instant even offline.
  const pendingItems = useOutboxItems(conversationId);

  const send = (msg: OutgoingMessage) => {
    void enqueueSend({
      client_id: crypto.randomUUID(),
      conversation_id: conversationId,
      type: msg.type,
      payload: msg.payload as Record<string, unknown>,
    });
  };

  const events = eventData?.events ?? [];
  // Defensive filter: a `message.text` event with no content and no
  // `withdrawn_at` is a ghost — we've seen it happen around streaming +
  // client-side retries, and rendering it surfaces as an empty purple
  // bubble with just a timestamp. Withdrawn messages keep passing through
  // because `MessageBubble` has its own "XYZ withdrew a message" pill.
  const sortedEvents = [...events]
    .filter(isRenderableEvent)
    .sort((a, b) => a.event_seq - b.event_seq);
  const pending = pendingItems.filter((p) => !events.some((e) => e.client_id === p.client_id));

  const myMembership = detail?.members.find((m) => m.actor_id === myActorId && m.left_at === null);
  const myRole = myMembership?.role ?? 'member';

  // ─── Mark-as-read ───────────────────────────────────────────────────
  //
  // "Reading" = the owner (primary perspective) or the agent itself
  // actually looking at the messages. Owner-as-agent (secondary
  // perspective) is read-only — the worker would 403
  // ACTING_AS_FORBIDDEN on the PATCH, so we short-circuit client-side
  // too for a clean UX.
  //
  // Trigger fires whenever:
  //   • the conversation opens with events loaded,
  //   • a new real-time event pushes the seq forward,
  //   • the user refocuses the tab with pending seq bumps,
  // and only when the tab is actually visible — we don't want to quietly
  // "read" messages that arrived while the user was in a different app.
  //
  // `markedRef` gates against re-sending the same seq. The server adds a
  // `GREATEST(current, incoming)` so concurrent writes can't roll the
  // frontier backwards, but the ref also saves us a redundant request.
  const maxSeenSeq = sortedEvents[sortedEvents.length - 1]?.event_seq ?? null;
  const markedRef = useRef<number | null>(null);
  const markRead = useMutation({
    mutationFn: (seq: number) =>
      apiFetch(`/v1/conversations/${conversationId}/my-settings`, {
        method: 'PATCH',
        body: JSON.stringify({ last_read_event_seq: seq }),
      }),
  });

  const maybeMarkRead = useCallback(() => {
    if (actingAs) return;
    if (maxSeenSeq === null) return;
    if (document.visibilityState !== 'visible') return;
    if (markedRef.current !== null && markedRef.current >= maxSeenSeq) return;
    markedRef.current = maxSeenSeq;

    // Optimistic: drop the list row's unread_count to 0 immediately so the
    // badge disappears the moment the user clicks in — no round-trip wait.
    qc.setQueryData<ConversationListCache>(qk.conversations.list(actingAs), (prev) =>
      prev
        ? {
            ...prev,
            conversations: prev.conversations.map((conv) =>
              conv.id === conversationId ? { ...conv, unread_count: 0 } : conv,
            ),
          }
        : prev,
    );
    markRead.mutate(maxSeenSeq);
  }, [actingAs, conversationId, maxSeenSeq, markRead, qc]);

  // Fire when the effect's deps change — new conversation, new events, etc.
  useEffect(() => {
    maybeMarkRead();
  }, [maybeMarkRead]);

  // And again when the user tabs back in: `visibilityState` is read from
  // the document at call time, not as a dep, so we wire a listener.
  useEffect(() => {
    document.addEventListener('visibilitychange', maybeMarkRead);
    return () => document.removeEventListener('visibilitychange', maybeMarkRead);
  }, [maybeMarkRead]);

  return (
    <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {/* h-14 matches the rail's LogoHeader and the middle column's search bar,
          keeping all three column dividers on one continuous horizontal line. */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <h2 className="truncate font-medium">{detail?.title ?? '…'}</h2>
        {detail?.type === 'group' && (
          <span className="shrink-0 text-xs text-muted-foreground">
            · {detail.members.filter((m) => m.left_at === null).length}
          </span>
        )}
        <button
          type="button"
          onClick={() => setInfoOpen((v) => !v)}
          aria-label={t('chat.info.title')}
          aria-pressed={infoOpen}
          className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[active=true]:bg-accent"
          data-active={infoOpen || undefined}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <SkeletonMessages count={4} />
        ) : sortedEvents.length === 0 && pending.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {t('chat.noMessages')}
          </div>
        ) : (
          <div className="space-y-3">
            {sortedEvents.map((e) =>
              e.type.startsWith('message.') ? (
                <MessageBubble key={e.id} event={e} isMine={e.actor.actor_id === myActorId} />
              ) : (
                <EventRenderer key={e.id} event={e} />
              ),
            )}
            {pending.map((p) => (
              <PendingMessageBubble key={p.client_id} item={p} />
            ))}
          </div>
        )}
      </div>

      {actingAs ? (
        <div className="flex items-center gap-2 border-t bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          <Eye className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('perspective.readOnly')}</span>
        </div>
      ) : (
        <Composer onSend={send} />
      )}

      {/* Right-edge slide-over. Always mounted so the slide-out transition
          runs; pointer-events-none when closed keeps it from stealing clicks
          from the chat underneath. */}
      {detail && (
        <ChatInfoPanel
          open={infoOpen}
          conversationId={detail.id}
          type={detail.type}
          title={detail.title}
          members={detail.members}
          myRole={myRole}
          myActorId={myActorId}
          pinned={detail.my_settings.pinned}
          mutedUntil={detail.my_settings.muted_until}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </div>
  );
}
