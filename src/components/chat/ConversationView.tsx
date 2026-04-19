import { Eye, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { SkeletonMessages } from '@/components/ui/skeleton-patterns';
import { useT } from '@/i18n';
import { enqueue as enqueueSend } from '@/lib/outbox';
import { usePerspective } from '@/lib/perspective';
import {
  useConversationDetail,
  useConversationEvents,
  useMarkRead,
  useMyActorId,
} from '@/lib/use-conversation';
import { ChatInfoPanel } from './ChatInfoPanel';
import { Composer, type OutgoingMessage } from './Composer';
import { EventRenderer } from './EventRenderer';
import { MessageBubble } from './MessageBubble';
import { PendingMessageBubble } from './PendingMessageBubble';

/**
 * Presentational shell for a conversation. All stateful concerns —
 * perspective, detail fetch, event feed + outbox dedup + realtime signal,
 * mark-as-read side-effects — live in `lib/use-conversation` hooks so
 * this file reads as layout + a send handler.
 */
export function ConversationView({ conversationId }: { conversationId: string }) {
  const t = useT();
  const { actingAs } = usePerspective();
  const [infoOpen, setInfoOpen] = useState(false);

  const myActorId = useMyActorId();
  const { data: detail } = useConversationDetail(conversationId);
  const { sortedEvents, pending, isLoading } = useConversationEvents(conversationId);
  useMarkRead(conversationId, sortedEvents[sortedEvents.length - 1]?.event_seq ?? null);

  const send = (msg: OutgoingMessage) => {
    void enqueueSend({
      client_id: crypto.randomUUID(),
      conversation_id: conversationId,
      type: msg.type,
      payload: msg.payload as Record<string, unknown>,
    });
  };

  const myMembership = detail?.members.find((m) => m.actor_id === myActorId && m.left_at === null);
  const myRole = myMembership?.role ?? 'member';
  const activeMemberCount = detail?.members.filter((m) => m.left_at === null).length ?? 0;

  return (
    <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {/* h-14 matches the rail's LogoHeader and the middle column's search bar,
          keeping all three column dividers on one continuous horizontal line. */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <h2 className="truncate font-medium">{detail?.title ?? '…'}</h2>
        {detail?.type === 'group' && (
          <span className="shrink-0 text-xs text-muted-foreground">· {activeMemberCount}</span>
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
