// Handlers push fusionnés au service worker généré par next-pwa (customWorkerDir: "worker").
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Control Center', message: event.data ? event.data.text() : '' };
  }

  const isEnglish = data.kind === 'english';
  const options = {
    body: data.message || data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    data: { url: data.url || '/dashboard', sessionId: data.sessionId, actionToken: data.actionToken },
  };

  if (isEnglish && data.actionToken) {
    options.actions = [
      { action: 'start', title: 'Commencer' },
      { action: 'snooze10', title: '+10 min' },
      { action: 'snooze30', title: '+30 min' },
      { action: 'skip', title: 'Passer' },
    ];
  }

  event.waitUntil(self.registration.showNotification(data.title || 'Control Center', options));
});

self.addEventListener('notificationclick', (event) => {
  const { url, actionToken } = event.notification.data || {};
  const action = event.action;
  event.notification.close();

  // Les boutons de report / passage / suspension appellent l'API avec le jeton signé.
  if (action && action !== 'start' && actionToken) {
    event.waitUntil(
      fetch('/api/english/notifications/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: actionToken, action }),
      }).catch(() => undefined)
    );
    return;
  }

  const target = new URL(url || '/dashboard', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(target).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
