'use client';

import { eapi } from './client';
import { getReadyServiceWorker } from '@/lib/notifications/serviceWorker';

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

// Abonnement push : gère l'absence de support, les permissions refusées et les iPhone hors PWA.
export async function enablePushNotifications(): Promise<{ ok: boolean; message: string }> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    const ios = /iphone|ipad/i.test(navigator.userAgent);
    return {
      ok: false,
      message: ios
        ? "Sur iPhone, ajoutez d'abord l'app à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis rouvrez-la pour activer les notifications."
        : 'Ce navigateur ne supporte pas les notifications push.',
    };
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: 'Permission refusée. Autorisez les notifications dans les réglages du navigateur.' };
  }
  try {
    const { publicKey } = await eapi<{ publicKey: string | null }>('push');
    if (!publicKey) return { ok: false, message: 'Notifications non configurées côté serveur (clé VAPID manquante).' };
    const registration = await getReadyServiceWorker();
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      }));
    await eapi('push', { body: { subscription: subscription.toJSON() } });
    return { ok: true, message: 'Notifications activées sur cet appareil.' };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Impossible d'activer les notifications." };
  }
}
