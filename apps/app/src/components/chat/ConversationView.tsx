import type { Event, MeResponse } from '@talklick/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { perspectiveKey, usePerspective } from '@/lib/perspective';
import { Composer } from './Composer';
import { EventRenderer } from './EventRenderer';
import { MessageBubble } from './MessageBubble';
import { SendDirectiveDialog } from './SendDirectiveDialog';

interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  group_name: string | null;
  members: Array<{ actor_id: string; display_name: string; handle: string }>;
}

export function ConversationView({ conversationId }: { conversationId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const { actingAs } = usePerspective();
  const pKey = perspectiveKey(actingAs);

  const { data: myAgents } = useQuery<{ agents: Array<{ actor_id: string; handle: string }> }>({
    queryKey: ['my-agents'],
    queryFn: () => apiFetch('/v1/agents'),
    enabled: !!actingAs,
  });
  const activeAgent = actingAs ? myAgents?.agents.find((a) => a.actor_id === actingAs) : null;

  // We need "my" actor id to flag own messages — primary uses /me, secondary
  // uses the agent we're acting as.
  const { data: me } = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: () => apiFetch('/v1/me'),
    enabled: !actingAs,
  });
  const myActorId = actingAs ?? me?.id ?? null;

  const { data: detail } = useQuery<ConversationDetail>({
    queryKey: ['conversation', pKey, conversationId],
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}`, { actingAs }),
  });

  const { data: eventData, isLoading } = useQuery<{ events: Event[] }>({
    queryKey: ['events', pKey, conversationId],
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}/events?limit=50`, { actingAs }),
  });

  const send = useMutation({
    mutationFn: (content: string) =>
      apiFetch(`/v1/conversations/${conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'message.text',
          payload: { content, formatting: 'plain' },
          client_id: crypto.randomUUID(),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['events', pKey, conversationId] }),
  });

  const events = eventData?.events ?? [];
  const sorted = [...events].sort((a, b) => a.event_seq - b.event_seq);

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
        ) : sorted.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {t('chat.noMessages')}
          </div>
        ) : (
          <div className="space-y-3">
            {sorted.map((e) =>
              e.type.startsWith('message.') ? (
                <MessageBubble key={e.id} event={e} isMine={e.actor.actor_id === myActorId} />
              ) : (
                <EventRenderer key={e.id} event={e} />
              ),
            )}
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
              agentHandle={activeAgent.handle.replace(/^@/, '')}
            />
          )}
        </div>
      ) : (
        <Composer onSend={(content) => send.mutate(content)} disabled={send.isPending} />
      )}
    </div>
  );
}
