import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { drain, type OutboxItem, read, subscribe } from './outbox';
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

    // Invalidate React Query caches for *drained* conversations — the set
    // of conversation ids present in the previous snapshot but gone from
    // the current one. This is how the pending bubble yields to the real
    // event without waiting for the next WS tick.
    let prevClientIds = new Set(snapshot.map((i) => i.client_id));
    let prevConvByClient = new Map(snapshot.map((i) => [i.client_id, i.conversation_id]));
    const unsubscribe = subscribe((items) => {
      const currentClientIds = new Set(items.map((i) => i.client_id));
      const drainedConvs = new Set<string>();
      for (const id of prevClientIds) {
        if (!currentClientIds.has(id)) {
          const convId = prevConvByClient.get(id);
          if (convId) drainedConvs.add(convId);
        }
      }
      if (drainedConvs.size > 0) {
        for (const convId of drainedConvs) {
          qc.invalidateQueries({ queryKey: qk.events.list(convId) });
        }
        qc.invalidateQueries({ queryKey: qk.conversations.list(null) });
      }
      prevClientIds = currentClientIds;
      prevConvByClient = new Map(items.map((i) => [i.client_id, i.conversation_id]));
    });

    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [qc]);

  return null;
}
