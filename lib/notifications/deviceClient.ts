"use client";

import { getAuthHeaders } from "@/lib/auth/clientSession";
import { syncAppBadge } from "./appBadge";
import { getReadyServiceWorker } from "./serviceWorker";
import type { DashboardModuleId } from "../modules/dashboardModules";
import type { PushMode } from "./presentation";

type Config = { publicKey: string | null; configured: boolean; preview: boolean };
type Result = { ok: boolean; preview?: boolean; unreadCount?: number; scheduled?: boolean };

async function deviceApi<T>(body?: unknown, suffix = ""): Promise<T> {
  const response = await fetch("/api/notifications/device" + suffix, {
    method: body ? "POST" : "GET",
    headers: await getAuthHeaders(Boolean(body)),
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Erreur de notification");
  return payload as T;
}

function decodeVapid(key: string) {
  const padding = "=".repeat((4 - key.length % 4) % 4);
  return Uint8Array.from(atob((key + padding).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function support() {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
}

export async function activateBadgeDevice(userId: string): Promise<Result> {
  if (!support()) throw new Error("Sur iPhone, installe d’abord l’application depuis Safari sur l’écran d’accueil et ouvre-la depuis son icône.");
  // La permission doit être demandée à partir du clic de l'utilisateur (iOS).
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Autorise les notifications et les pastilles dans les réglages de ton appareil.");
  const config = await deviceApi<Config>();
  if (!config.configured || !config.publicKey) throw new Error("Clés de notification VAPID absentes sur cet environnement.");
  const registration = await getReadyServiceWorker();
  const subscription = await registration.pushManager.getSubscription() ||
    await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapid(config.publicKey) });
  const result = await deviceApi<Result>({ action: "register", subscription: subscription.toJSON() });
  if (typeof result.unreadCount === "number") await syncAppBadge(userId, result.unreadCount);
  return result;
}

export async function getNotificationPreferences(): Promise<{ preview: boolean }> {
  return deviceApi<{ preview: boolean }>(undefined, "?preferences=1");
}

export async function sendDeviceBadgeTest(mode: PushMode, module: DashboardModuleId): Promise<Result> {
  if (!support() || Notification.permission !== "granted") throw new Error("Active d’abord les notifications sur cet appareil.");
  const registration = await getReadyServiceWorker();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) throw new Error("Active d’abord les notifications sur cet appareil.");
  return deviceApi<Result>({ action: "test", subscription: subscription.toJSON(), mode, module });
}
