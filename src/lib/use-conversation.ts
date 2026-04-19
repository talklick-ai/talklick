import type { Event, MeResponse } from '@shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { apiFetch } from './api';
import { useConversationSocket } from './conversation-socket';
import { usePerspective } from './perspective';
import { qk } from './query-keys';
import { useOutboxItems } from './use-outbox';

/**
 * Hooks that back the conversation-view component.
 *
 * Split out so each concern — identity resolution, detail fetch, event
 * feed (with outbox dedup + realtime signal + render filter), and
 * mark-as-read — lives in one self-describing function. Keeps the view
 * layer presentational and each moving part testable in isolation.
 */

interface MemberDetail {
  actor_id: string;
  display_name: string;
  avatar_url: string | null;
  type: 'human' | 'agent';
  role: 'owner' | 'admin' | 'member';
  left_at: string | null;
  deleted_at: string | null;
}

export interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  title: string;
  members: MemberDetail[];
  my_settings: {
    muted_until: string | null;
    pinned: boolean;
  };
}

interface ConversationListCache {
  conversations: Array<{ id: string; unread_count: number }>;
}

/** Who is "me" in this view — actingAs wins (secondary perspective),
 *  otherwise /me. Returns null while the /me fetch is in flight. */
export function useMyActorId(): string | null {
  const { actingAs } = usePerspective();
  const { data: me } = useQuery<MeResponse>({
    queryKey: qk.me.self(),
    queryFn: () => apiFetch('/v1/me'),
    enabled: !actingAs,
  });
  return actingAs ?? me?.id ?? null;
}

/** `/v1/conversations/:id` detail — perspective-scoped (peer's membership
 *  view of the chat can differ from the owner's, e.g. `my_settings`). */
export function useConversationDetail(conversationId: string) {
  const { actingAs } = usePerspective();
  return useQuery<ConversationDetail>({
    queryKey: qk.conversations.detail(actingAs, conversationId),
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}`, { actingAs }),
  });
}

/** Event feed: server events + real-time WS signal + pending outbox
 *  items, deduped by `client_id` and sorted by `event_seq`. `pending`
 *  is already filtered to items the server hasn't acknowledged yet, so
 *  the caller can concat it after `sortedEvents` without extra work. */
export function useConversationEvents(conversationId: string) {
  const { actingAs } = usePerspective();

  // Events are perspective-invariant — same events regardless of who's
  // reading. Cache is keyed by conversation only; primary + secondary
  // perspectives hit the same entry.
  const { data, isLoading } = useQuery<{ events: Event[] }>({
    queryKey: qk.events.list(conversationId),
    queryFn: () => apiFetch(`/v1/conversations/${conversationId}/events?limit=50`, { actingAs }),
  });

  // Real-time signal only — WS invalidates the events query on every new
  // event, the REST refetch re-establishes the authoritative shape.
  useConversationSocket(conversationId);

  const pendingItems = useOutboxItems(conversationId);

  const events = data?.events ?? [];
  // Defensive filter: a `message.text` event with no content and no
  // `withdrawn_at` is a ghost — we've seen it happen around streaming +
  // client-side retries, and rendering one surfaces as an empty purple
  // bubble with just a timestamp. Withdrawn messages keep passing
  // through because `MessageBubble` has its own "XYZ withdrew a
  // message" pill.
  const sortedEvents = [...events]
    .filter(isRenderableEvent)
    .sort((a, b) => a.event_seq - b.event_seq);
  const pending = pendingItems.filter((p) => !events.some((e) => e.client_id === p.client_id));

  return { sortedEvents, pending, isLoading };
}

function isRenderableEvent(event: Event): boolean {
  if (event.withdrawn_at) return true;
  if (event.type === 'message.text') {
    const content = (event.payload as { content?: unknown } | null)?.content;
    return typeof content === 'string' && content.trim().length > 0;
  }
  return true;
}

/**
 * Mark-as-read tracker. Fires a PATCH against
 * `/conversations/:id/my-settings` with the latest seen `event_seq`
 * whenever the view is visible and the local `markedRef` trails that
 * number. Triggers:
 *   • whenever events advance,
 *   • when the tab becomes visible,
 *   • on mount with an already-populated feed.
 *
 * Secondary perspective (owner acting-as-agent) short-circuits — the
 * worker would 403 ACTING_AS_FORBIDDEN on the PATCH. The server also
 * applies `GREATEST(current, incoming)` so the PATCH is idempotent and
 * monotonic; the ref just saves redundant round-trips.
 */
export function useMarkRead(conversationId: string, maxSeenSeq: number | null): void {
  const { actingAs } = usePerspective();
  const qc = useQueryClient();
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

    // Optimistic badge clear on the list — the red dot vanishes the
    // instant the view opens, no round-trip wait.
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

  useEffect(() => {
    maybeMarkRead();
  }, [maybeMarkRead]);

  useEffect(() => {
    document.addEventListener('visibilitychange', maybeMarkRead);
    return () => document.removeEventListener('visibilitychange', maybeMarkRead);
  }, [maybeMarkRead]);
}
