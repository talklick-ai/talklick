import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { apiFetch } from './api';
import { drain, type OutboxItem, read, registerAfterSendHook, subscribe } from './outbox';
import { qk } from './query-keys';

const EMPTY: OutboxItem[] = [];
let snapshot: OutboxItem[] = EMPTY;
let initialized = false;

function getSnapshot(): OutboxItem[] {
  return snapshot;
}

function subscribeToOutbox(onChange: () => void): () => void {
  if (!initialized) {
    initialized = true;
    read().then((items) => {
      snapshot = items;
      onChange();
    });
  }
  return subscribe((items) => {
    snapshot = items;
    onChange();
  });
}

/** Items in the outbox, optionally filtered to one conversation. */
export function useOutboxItems(conversationId?: string): OutboxItem[] {
  const all = useSyncExternalStore(subscribeToOutbox, getSnapshot, getSnapshot);
  if (!conversationId) return all;
  return all.filter((i) => i.conversation_id === conversationId);
}

/**
 * App-level driver: kicks a drain on mount, on `online`, and whenever the
 * outbox grows; invalidates relevant React Query caches after successful
 * sends so the real events replace the pending ones.
 *
 * Mount this once at the root — not per page.
 */
export function OutboxDriver(): null {
  const qc = useQueryClient();

  useEffect(() => {
    void drain();

    const onOnline = () => {
      void drain();
    };
    window.addEventListener('online', onOnline);

    // Periodic retry — lets failed-but-not-terminal items (429, transient
    // 5xx) heal without user action.
    const timer = window.setInterval(() => {
      if (navigator.onLine) void drain();
    }, 30_000);

    // Close the "gap frame" between pending removal and real event arrival.
    // The drainer calls this hook AFTER the server accepts the message but
    // BEFORE it removes the item from the outbox. We synchronously refetch
    // the events page; `ConversationView`'s pending-filter dedupes by
    // `client_id` so the moment the real event lands in cache the pending
    // bubble filters out in the same React commit — no visible flicker.
    registerAfterSendHook(async (conversationId) => {
      // `actingAs` is always null here — outbox items only come from the
      // Composer, which is disabled in secondary perspective.
      await qc.fetchQuery({
        queryKey: qk.events.list(conversationId),
        queryFn: () => apiFetch(`/v1/conversations/${conversationId}/events?limit=50`),
        staleTime: 0,
      });
      // Also nudge the conversation list so the row's last-event timestamp
      // and preview stay in sync. Non-blocking background refresh.
      void qc.invalidateQueries({ queryKey: qk.conversations.list(null) });
    });

    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
      registerAfterSendHook(null);
    };
  }, [qc]);

  return null;
}
