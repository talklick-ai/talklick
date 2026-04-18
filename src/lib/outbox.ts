import { get, set } from 'idb-keyval';
import { ApiError, apiFetch } from './api';

/**
 * Persistent send-message outbox.
 *
 * Every user-initiated send is enqueued here first, then drained asynchronously.
 * If the browser is offline the items stay put and the drainer retries them
 * when we come back online — no message gets lost to a hiccup, the UI stays
 * instant (we don't block on the network), and the same primitive handles
 * "sent while scrolling" as well as "typed on the subway".
 *
 * Storage is IndexedDB via idb-keyval so the outbox survives reloads.
 * Deduplication is on `client_id` — the server treats identical client ids
 * on the same conversation as idempotent, so replay after a partial failure
 * never produces duplicates.
 */

export const OUTBOX_KEY = 'talklick.outbox.v1';
const MAX_ATTEMPTS = 8;

export type OutboxStatus = 'pending' | 'sending' | 'failed';

export interface OutboxItem {
  client_id: string;
  conversation_id: string;
  type: string;
  payload: Record<string, unknown>;
  in_reply_to_event_id?: string;
  created_at: number;
  attempts: number;
  status: OutboxStatus;
  last_error?: string;
}

type Listener = (items: OutboxItem[]) => void;

/** After-send hook: called once per successfully delivered message, *before*
 *  the item is removed from the outbox. Its job is to seed the events-query
 *  cache with the fresh page from the server so there's no visual gap
 *  between "pending bubble removed" and "real bubble appears". Only one
 *  hook at a time — `OutboxDriver` at the app root registers it. */
type AfterSendHook = (conversationId: string) => Promise<void>;
let afterSendHook: AfterSendHook | null = null;
export function registerAfterSendHook(fn: AfterSendHook | null): void {
  afterSendHook = fn;
}

let cache: OutboxItem[] | null = null;
let loadPromise: Promise<OutboxItem[]> | null = null;
const listeners = new Set<Listener>();
let draining = false;

async function load(): Promise<OutboxItem[]> {
  if (cache) return cache;
  loadPromise ??= (async () => {
    const raw = (await get(OUTBOX_KEY)) as OutboxItem[] | undefined;
    cache = Array.isArray(raw) ? raw : [];
    return cache;
  })();
  return loadPromise;
}

async function save(items: OutboxItem[]): Promise<void> {
  cache = items;
  await set(OUTBOX_KEY, items);
  for (const l of listeners) l(items);
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  // Emit current snapshot synchronously if already loaded.
  if (cache) l(cache);
  else load().then((items) => l(items));
  return () => listeners.delete(l);
}

export async function read(): Promise<OutboxItem[]> {
  return (await load()).slice();
}

export async function enqueue(
  input: Omit<OutboxItem, 'created_at' | 'attempts' | 'status'>,
): Promise<void> {
  const items = await load();
  if (items.some((i) => i.client_id === input.client_id)) return;
  const item: OutboxItem = {
    ...input,
    created_at: Date.now(),
    attempts: 0,
    status: 'pending',
  };
  await save([...items, item]);
  void drain();
}

export async function removeByClientId(clientId: string): Promise<void> {
  const items = await load();
  await save(items.filter((i) => i.client_id !== clientId));
}

/**
 * Drain attempt: walk the queue once, POSTing each pending item. Stops at
 * the first network failure so we don't hammer a dead connection; a later
 * online event or timer kicks us again.
 *
 * Server errors (4xx that aren't 429) are treated as terminal for that
 * item — the queue isn't a retry-forever loop on bad input.
 */
export async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    let items = await load();
    for (const item of items) {
      if (item.status === 'sending') continue;
      if (item.attempts >= MAX_ATTEMPTS) continue;

      await patch(item.client_id, { status: 'sending' });
      items = await load();

      try {
        await apiFetch(`/v1/conversations/${encodeURIComponent(item.conversation_id)}/messages`, {
          method: 'POST',
          showErrorToast: false,
          body: JSON.stringify({
            type: item.type,
            payload: item.payload,
            in_reply_to_event_id: item.in_reply_to_event_id,
            client_id: item.client_id,
          }),
        });
        // Hand off to the app-level driver first so it can pull the real
        // event into the events cache; only THEN drop the pending item.
        // The effect is seamless: the PendingMessageBubble filter already
        // dedupes by `client_id`, so the moment the real event lands the
        // pending one is hidden in the same React commit — no "gap
        // frame" where the bubble disappears and then reappears.
        if (afterSendHook) {
          try {
            await afterSendHook(item.conversation_id);
          } catch {
            // Never let a hook failure block draining the outbox —
            // the message did send, so the item must be removed.
          }
        }
        await removeByClientId(item.client_id);
        items = await load();
      } catch (err) {
        const terminal = err instanceof ApiError && err.status >= 400 && err.status !== 429;
        if (terminal) {
          await patch(item.client_id, {
            status: 'failed',
            attempts: item.attempts + 1,
            last_error: err.message,
          });
          items = await load();
        } else {
          await patch(item.client_id, {
            status: 'pending',
            attempts: item.attempts + 1,
            last_error: err instanceof Error ? err.message : String(err),
          });
          // Stop the drain; likely offline. Caller will retry us later.
          return;
        }
      }
    }
  } finally {
    draining = false;
  }
}

async function patch(clientId: string, patchFields: Partial<OutboxItem>): Promise<void> {
  const items = await load();
  await save(items.map((i) => (i.client_id === clientId ? { ...i, ...patchFields } : i)));
}
