"use client";

export const NOTIFICATIONS_CHANGED_EVENT = "control-center:notifications-changed";

type BadgeNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export function announceNotificationsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
}

// Un badge ne contient que le nombre réel de notifications non lues.
export async function syncAppBadge(userId: string | null, count: number) {
  if (typeof navigator === "undefined" || !Number.isSafeInteger(count) || count < 0) return;
  const nav = navigator as BadgeNavigator;
  const state = { type: "control-center:badge-sync", userId, count, updatedAt: Date.now() };
  try {
    if (count === 0 && nav.clearAppBadge) await nav.clearAppBadge();
    else if (nav.setAppBadge) await nav.setAppBadge(count);
  } catch {
    // Une permission refusée ou un navigateur non compatible ne bloque pas l'app.
  }
  if ("serviceWorker" in nav) {
    try {
      const registration = await nav.serviceWorker.getRegistration();
      (nav.serviceWorker.controller || registration?.active)?.postMessage(state);
    } catch { /* La prochaine synchronisation réessaiera. */ }
  }
}
