// Service worker autonome : aucun fichier de build à précharger pour démarrer.
// Le même périmètre "/" conserve les abonnements push déjà enregistrés.
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Les pages et données privées restent chargées directement depuis le réseau.
// Le worker ne met pas en cache de réponses API, sessions ou pages personnelles.

// Compteur absolu, limité au compte connecté sur cette installation.
const badgeCacheName = 'control-center-app-badge-v1';
const badgeCacheKey = new URL('/__control_center_app_badge_state__', self.location.origin).href;
let badgeQueue = Promise.resolve();
let badgeState;

function enqueueBadge(job) {
  const operation = badgeQueue.then(job, job);
  badgeQueue = operation.catch(() => undefined);
  return operation.catch(() => undefined);
}

async function readBadgeState() {
  if (badgeState !== undefined) return badgeState;
  try {
    const cache = await caches.open(badgeCacheName);
    const saved = await cache.match(badgeCacheKey);
    badgeState = saved ? await saved.json() : null;
  } catch { badgeState = null; }
  return badgeState;
}

async function saveBadgeState(state) {
  badgeState = state;
  try {
    const cache = await caches.open(badgeCacheName);
    await cache.put(badgeCacheKey, new Response(JSON.stringify(state)));
  } catch { /* Continue même si CacheStorage est indisponible. */ }
}

async function renderBadge(count) {
  if (count === 0 && typeof self.navigator.clearAppBadge === 'function') {
    await self.navigator.clearAppBadge();
  } else if (typeof self.navigator.setAppBadge === 'function') {
    await self.navigator.setAppBadge(count);
  }
}

function validBadgeCount(count) {
  return Number.isSafeInteger(count) && count >= 0;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data?.type !== 'control-center:badge-sync' || !validBadgeCount(data.count) ||
      !Number.isFinite(data.updatedAt) || (data.userId !== null && typeof data.userId !== 'string')) return;
  event.waitUntil(enqueueBadge(async () => {
    const prior = await readBadgeState();
    if (prior && prior.userId === data.userId && prior.updatedAt > data.updatedAt) return;
    await saveBadgeState({ userId: data.userId, count: data.count, updatedAt: data.updatedAt });
    await renderBadge(data.count);
  }));
});

async function applyPushBadge(data) {
  if (!validBadgeCount(data.badgeCount) || typeof data.badgeUserId !== 'string' ||
      !Number.isFinite(data.badgeUpdatedAt)) return;
  await enqueueBadge(async () => {
    const prior = await readBadgeState();
    // Un ancien push d'un autre compte ou arrivé en retard ne réactive pas la pastille.
    if (!prior || prior.userId !== data.badgeUserId || prior.updatedAt > data.badgeUpdatedAt) return;
    await saveBadgeState({ userId: data.badgeUserId, count: data.badgeCount, updatedAt: data.badgeUpdatedAt });
    await renderBadge(data.badgeCount);
  });
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: 'control-center:badge-push' });
}

// Handlers push communs à Control Center et English Coach.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Control Center', message: event.data ? event.data.text() : '' };
  }

  if (!data || typeof data !== 'object') data = {};

  // Un ancien abonnement ne doit pas dévoiler de contenu détaillé après une déconnexion.
  const deliver = async () => {
    const prior = await readBadgeState();
    if (typeof data.badgeUserId === 'string' && (!prior || prior.userId !== data.badgeUserId)) {
      data = { ...data, title: 'Control Center', message: 'Tu as de nouvelles notifications dans Control Center.',
        url: '/dashboard/notifications', icon: '/icon-192.png' };
    }
    const isEnglish = data.kind === 'english';
    const options = {
    body: data.message || data.body || '',
    icon: typeof data.icon === 'string' && /^\/notification-icons\/(pro|perso|memoire|expenses|planning|courrier|emails|reunions|english)\.png$/.test(data.icon) ? data.icon : '/icon-192.png',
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

    await Promise.all([
      self.registration.showNotification(data.title || 'Control Center', options),
      applyPushBadge(data).catch(() => undefined),
    ]);
  };
  event.waitUntil(deliver());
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

  let target = new URL('/dashboard', self.location.origin).href;
  try {
    const candidate = new URL(url || '/dashboard', self.location.origin);
    if (candidate.origin === self.location.origin) target = candidate.href;
  } catch { /* Destination invalide : revenir à l’accueil. */ }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          try {
            const navigated = await client.navigate(target);
            if (navigated) return navigated.focus();
          } catch { /* Ouvrir une nouvelle fenêtre si la navigation échoue. */ }
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
