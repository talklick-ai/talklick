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

    // Invalidate query cache whenever the outbox shrinks (= something sent).
    let prevLen = snapshot.length;
    const unsubscribe = subscribe((items) => {
      if (items.length < prevLen) {
        // Drained something — refresh the affected conversations' event lists.
        const affected = new Set(items.map((i) => i.conversation_id));
        // Also invalidate conversations where a drain *just* completed;
        // the `prev` snapshot had items that are no longer present.
        for (const id of affected) {
          qc.invalidateQueries({ queryKey: qk.events.list(id) });
        }
        qc.invalidateQueries({ queryKey: qk.conversations.list(null) });
      }
      prevLen = items.length;
    });

    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [qc]);

  return null;
}
