/* Talklick service worker — Web Push only, nothing else.
 *
 * Kept intentionally tiny. When the push service wakes us up with a
 * message payload, we render the notification; when the user taps it,
 * we focus an existing Talklick tab (or open one) scoped to the target
 * conversation.
 *
 * The service worker is registered by src/lib/push.ts; that module also
 * handles subscription lifecycle. This file only runs in the SW scope.
 */

/// <reference lib="webworker" />

self.addEventListener('install', () => {
  // Take over immediately on first install so the first push after opt-in
  // is delivered without requiring a refresh.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data;
  try {
    data = event.data.json();
  } catch {
    // Payload wasn't JSON — ignore silently rather than showing junk.
    return;
  }
  const title = data.title || 'Talklick';
  const body = data.body || '';
  const conversationId = data.conversation_id;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      data: { conversationId },
      tag: conversationId ? `conv:${conversationId}` : undefined,
      renotify: false,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const conversationId = event.notification.data?.conversationId;
  const target = conversationId ? `/chat/${conversationId}` : '/';

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        const url = new URL(client.url);
        if (url.origin === self.location.origin) {
          await client.focus();
          client.postMessage({ type: 'push:navigate', path: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
