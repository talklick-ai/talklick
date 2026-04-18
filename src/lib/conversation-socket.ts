import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { qk } from './query-keys';

/**
 * Live-update the currently-open conversation.
 *
 * Opens a WebSocket to the per-conversation Durable Object; on every
 * `{ type: 'event', ... }` message the hook invalidates the React Query
 * cache so the events panel refetches. Handles reconnect with
 * exponential backoff.
 *
 * The WS is a tap-on-the-shoulder — no event data flows over it, only a
 * signal. The browser fetches the freshest page from REST on each poke.
 * This keeps event shape single-sourced at the REST layer and means a
 * dropped WS degrades to "30s perceptible latency" rather than "stale
 * forever".
 */
export function useConversationSocket(conversationId: string | null): void {
  const qc = useQueryClient();

  useEffect(() => {
    if (!conversationId) return;

    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let closed = false;

    const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${
      window.location.host
    }/v1/conversations/${encodeURIComponent(conversationId)}/ws`;

    function scheduleReconnect() {
      if (closed) return;
      const delay = Math.min(1000 * 2 ** attempt, 30_000);
      attempt += 1;
      retryTimer = setTimeout(connect, delay);
    }

    function connect() {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.addEventListener('open', () => {
        attempt = 0;
        // On every (re)connect, refetch the events page in case we missed
        // anything while disconnected. Cheap; REST already caches.
        qc.invalidateQueries({ queryKey: qk.events.list(conversationId as string) });
      });

      ws.addEventListener('message', (evt) => {
        let msg: unknown;
        try {
          msg = JSON.parse(evt.data as string);
        } catch {
          return;
        }
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { type?: string }).type === 'event'
        ) {
          qc.invalidateQueries({ queryKey: qk.events.list(conversationId as string) });
          qc.invalidateQueries({ queryKey: qk.conversations.list(null) });
        }
      });

      ws.addEventListener('close', () => {
        ws = null;
        scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        try {
          ws?.close();
        } catch {
          /* ignore */
        }
      });
    }

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [conversationId, qc]);
}
