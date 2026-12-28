import "server-only";
import * as webpush from "web-push";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type DeviceSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

// N'autoriser que les services Web Push connus (jamais une URL arbitraire).
export function parseDeviceSubscription(value: unknown): DeviceSubscription | null {
  if (!value || typeof value !== "object") return null;
  const sub = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof sub.endpoint !== "string" || sub.endpoint.length > 2000 ||
      typeof sub.keys?.p256dh !== "string" || typeof sub.keys.auth !== "string") return null;
  try {
    const url = new URL(sub.endpoint);
    const host = url.hostname.toLowerCase();
    const allowed = host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" ||
      host === "web.push.apple.com" || host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com");
    if (url.protocol !== "https:" || url.port || url.username || url.password || !allowed ||
        !/^[A-Za-z0-9_-]{80,120}={0,2}$/.test(sub.keys.p256dh) ||
        !/^[A-Za-z0-9_-]{20,30}={0,2}$/.test(sub.keys.auth)) return null;
    return { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
  } catch { return null; }
}

let vapidReady = false;
function configureVapid() {
  if (vapidReady) return;
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) throw new Error("Clés VAPID manquantes");
  webpush.setVapidDetails("mailto:fred@controlcenter.com", publicKey, privateKey);
  vapidReady = true;
}

export async function countUnread(userId: string) {
  const { count, error } = await getSupabaseAdminClient().from("notifications")
    .select("id", { count: "exact", head: true }).eq("user_id", userId).eq("read", false);
  if (error || count === null) throw new Error("Comptage des notifications impossible");
  return count;
}

function badgePayload(userId: string, count: number, test = false) {
  return {
    title: test ? "Control Center — test" : "Control Center",
    message: test ? "Ta notification de test est arrivée." : "Tu as de nouvelles notifications dans Control Center.",
    url: "/dashboard/notifications",
    badgeCount: count,
    badgeUserId: userId,
    badgeUpdatedAt: Date.now(),
    tag: test ? "control-center-badge-test" : "control-center-notifications",
  };
}

export async function sendBadgeTest(userId: string, sub: DeviceSubscription) {
  configureVapid();
  const count = await countUnread(userId);
  await webpush.sendNotification(sub, JSON.stringify(badgePayload(userId, count, true)), { TTL: 300 });
}

// Aucun push automatique depuis une Preview, qui partage éventuellement la base de production.
// Le push est secondaire : une panne de livraison ne doit jamais annuler une notification en base.
export async function publishNotificationBadge(userId: string) {
  if (process.env.VERCEL_ENV !== "production") return;
  try {
    const admin = getSupabaseAdminClient();
    const { data: settings, error: settingsError } = await admin.from("notification_settings")
      .select("push_enabled").eq("user_id", userId).maybeSingle();
    if (settingsError || !settings?.push_enabled) return;
    const { data: subscriptions, error } = await admin.from("push_subscriptions")
      .select("id,endpoint,p256dh,auth").eq("user_id", userId);
    if (error || !subscriptions?.length) return;
    configureVapid();
    const count = await countUnread(userId);
    if (count === 0) return;
    const payload = JSON.stringify(badgePayload(userId, count));
    await Promise.allSettled(subscriptions.map(async (row) => {
      const sub = parseDeviceSubscription({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } });
      if (!sub) return;
      try {
        await webpush.sendNotification(sub, payload, { TTL: 3600 });
      } catch (reason) {
        const status = (reason as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await admin.from("push_subscriptions").delete().eq("id", row.id).eq("user_id", userId);
        } else {
          console.warn("[notifications] push non livré", status || "error");
        }
      }
    }));
  } catch {
    console.warn("[notifications] push indisponible");
  }
}

// Les anciens crons acceptent x-vercel-cron. Pour envoyer des push, il faut
// aussi un secret serveur vérifié, afin qu'un appel externe ne puisse pas les déclencher.
export function isTrustedNotificationCron(req: Request, legacySecret?: string) {
  const bearer = req.headers.get("authorization");
  return [process.env.CRON_SECRET, legacySecret].some((secret) => Boolean(secret && bearer === `Bearer ${secret}`));
}
