import { apiFetch } from './api';

/**
 * Web Push client helpers. Thin wrappers around the Notification,
 * ServiceWorker, and PushManager APIs so the UI layer doesn't have to
 * juggle three async surfaces.
 *
 * Contract:
 *   - `registerServiceWorker` is idempotent and cheap; call once on app boot.
 *   - `subscribeToPush` requests permission, subscribes, and POSTs to the
 *     server. Returns the subscription id the server persisted so the UI
 *     can later unsubscribe.
 *   - `unsubscribeFromPush` revokes both the local PushManager subscription
 *     and the server row.
 *
 * iOS Safari quirk: Push only works when the site is installed as a PWA
 * (16.4+). `isPushSupported()` returns false in plain Safari, so the UI
 * should hide the "enable notifications" affordance there.
 */

const SUB_ID_KEY = 'talklick.push.subId';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function currentPermission(): NotificationPermission {
  if (typeof Notification === 'undefined') return 'denied';
  return Notification.permission;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

async function fetchPublicKey(): Promise<string | null> {
  try {
    const r = await apiFetch<{ public_key: string }>('/v1/push/public-key', {
      showErrorToast: false,
    });
    return r.public_key;
  } catch {
    return null;
  }
}

// base64url (RFC 4648 §5) — browser runtime's local copy. Siblings in
// `worker/lib/webpush.ts` (Workers) and `scripts/gen-vapid.ts` (Node)
// share the name but each keeps its own runtime-appropriate types.

function b64uDecode(s: string): ArrayBuffer {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return buf;
}

function b64uEncode(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i] as number);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function subscribeToPush(): Promise<
  { ok: true; id: string } | { ok: false; reason: 'unsupported' | 'denied' | 'server' }
> {
  if (!isPushSupported()) return { ok: false, reason: 'unsupported' };

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'denied' };

  const reg = await registerServiceWorker();
  if (!reg) return { ok: false, reason: 'unsupported' };

  const publicKey = await fetchPublicKey();
  if (!publicKey) return { ok: false, reason: 'server' };

  // Reuse an existing subscription if the SW has one; this handles the
  // "user disabled and re-enabled" case without asking the push service
  // for a fresh endpoint (which can be rate-limited).
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64uDecode(publicKey),
    });
  }

  const p256dh = b64uEncode(sub.getKey('p256dh'));
  const auth = b64uEncode(sub.getKey('auth'));

  try {
    const saved = await apiFetch<{ id: string }>('/v1/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: { p256dh, auth },
      }),
    });
    localStorage.setItem(SUB_ID_KEY, saved.id);
    return { ok: true, id: saved.id };
  } catch {
    // Server refused — drop the client-side sub so we don't end up with a
    // subscription the server can't deliver to.
    await sub.unsubscribe().catch(() => undefined);
    return { ok: false, reason: 'server' };
  }
}

export async function unsubscribeFromPush(): Promise<void> {
  const id = localStorage.getItem(SUB_ID_KEY);
  if (id) {
    await apiFetch(`/v1/push/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      showErrorToast: false,
    }).catch(() => undefined);
    localStorage.removeItem(SUB_ID_KEY);
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe().catch(() => undefined);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg?.pushManager.getSubscription() ?? null;
}
