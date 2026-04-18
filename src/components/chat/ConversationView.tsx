import type { Event, MeResponse } from '@shared';
import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import type { SidebarAgent } from '@/components/AppShell';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { useConversationSocket } from '@/lib/conversation-socket';
import { enqueue as enqueueSend } from '@/lib/outbox';
import { usePerspective } from '@/lib/perspective';
import { qk } from '@/lib/query-keys';
import { useOutboxItems } from '@/lib/use-outbox';
import { Composer, type OutgoingMessage } from './Composer';
import { EventRenderer } from './EventRenderer';
import { MessageBubble } from './MessageBubble';
import { PendingMessageBubble } from './PendingMessageBubble';
import { SendDirectiveDialog } from './SendDirectiveDialog';

interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  members: Array<{ actor_id: string; display_name: string; handle: string | null }>;
}

export function ConversationView({ conversationId }: { conversationId: string }) {
  const t = useT();
  const { actingAs } = usePerspective();

  const { data: myAgents } = useQuery<{ agents: SidebarAgent[] }>({
    queryKey: qk.me.agents(),
    queryFn: () => apiFetch('/v1/agents'),
    enabled: !!actingAs,
  });
  const activeAgent = actingAs ? myAgents?.agents.find((a) => a.actor_id === actingAs) : null;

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
  // real events so the UI is instant even offline. The server's `client_id`
  // dedup means when a pending item finally sends, it lands as a real event
  // with the same id; we drop the pending copy.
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

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex h-14 items-center border-b px-4">
        <h2 className="font-medium">
          {detail?.group_name ?? detail?.members.map((m) => m.display_name).join(', ') ?? '…'}
        </h2>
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
        <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          <div className="flex min-w-0 items-center gap-2">
            <Eye className="h-4 w-4 shrink-0" />
            <span className="truncate">{t('perspective.readOnly')}</span>
          </div>
          {activeAgent && (
            <SendDirectiveDialog
              agentId={activeAgent.actor_id}
              agentName={activeAgent.display_name}
            />
          )}
        </div>
      ) : (
        <Composer onSend={send} />
      )}
    </div>
  );
}
