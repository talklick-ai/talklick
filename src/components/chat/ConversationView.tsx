import type { Event, MeResponse } from '@shared';
import { useQuery } from '@tanstack/react-query';
import { Eye, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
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

interface MemberDetail {
  actor_id: string;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  role: 'owner' | 'admin' | 'member';
  joined_at: string;
  left_at: string | null;
  group_nickname: string | null;
}

interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  group_avatar_url: string | null;
  title: string;
  peer: { actor_id: string; display_name: string; avatar_url: string | null } | null;
  group_preview: string | null;
  members: MemberDetail[];
  my_settings: {
    muted_until: string | null;
    pinned: boolean;
    hidden_from_list: boolean;
    remark: string | null;
    group_nickname: string | null;
    last_read_event_id: number | null;
  };
}

export function ConversationView({ conversationId }: { conversationId: string }) {
  const t = useT();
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
  const sortedEvents = [...events].sort((a, b) => a.event_seq - b.event_seq);
  const pending = pendingItems.filter((p) => !events.some((e) => e.client_id === p.client_id));

  const myMembership = detail?.members.find((m) => m.actor_id === myActorId && m.left_at === null);
  const myRole = myMembership?.role ?? 'member';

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
          <div className="text-sm text-muted-foreground">{t('common.loading')}</div>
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
