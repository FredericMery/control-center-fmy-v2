import { NextRequest, NextResponse, after } from "next/server";
import { getUserIdFromRequest } from "@/lib/auth/serverAuth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { countUnread, parseDeviceSubscription, sendBadgeTest } from "@/lib/notifications/server";
import { isNotificationModule, moduleTheme, normalizeMode, type Notice } from "@/lib/notifications/presentation";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const preview = process.env.VERCEL_ENV !== "production";

// Ne jamais renvoyer les valeurs secrètes : seuls les noms manquants sont affichés.
function missingVapidKeys() {
  const missing: string[] = [];
  if (!process.env.VAPID_PUBLIC_KEY?.trim()) missing.push("VAPID_PUBLIC_KEY");
  if (!process.env.VAPID_PRIVATE_KEY?.trim()) missing.push("VAPID_PRIVATE_KEY");
  return missing;
}

function vapidUnavailable(missing: string[]) {
  const environment = process.env.VERCEL_ENV || "local";
  const branch = process.env.VERCEL_GIT_COMMIT_REF || "inconnue";
  const revision = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "inconnue";
  const error = preview
    ? `VAPID non configuré : ${missing.join(", ")}. Environnement : ${environment} ; branche : ${branch} ; version : ${revision}.`
    : "Notifications non configurées côté serveur (VAPID).";
  return NextResponse.json({ error }, { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  if (!await getUserIdFromRequest(request)) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  // Réglage disponible même si les clés VAPID ne sont pas encore configurées.
  if (request.nextUrl.searchParams.has("preferences")) {
    return NextResponse.json({ preview }, { headers: { "Cache-Control": "no-store" } });
  }
  const missing = missingVapidKeys();
  if (missing.length) return vapidUnavailable(missing);
  return NextResponse.json(
    { publicKey: process.env.VAPID_PUBLIC_KEY!.trim(), configured: true, preview },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const body = await request.json().catch(() => null);
  const subscription = parseDeviceSubscription(body?.subscription);
  if (!subscription) return NextResponse.json({ error: "Abonnement push invalide" }, { status: 400 });
  const missing = missingVapidKeys();
  if (missing.length) return vapidUnavailable(missing);
  try {
    const admin = getSupabaseAdminClient();

    if (body.action === "register") {
      // La Preview peut tester l'abonnement, mais ne l'inscrit pas dans le service
      // global des notifications et n'active pas les préférences de production.
      if (!preview) {
        const { data: existing, error: lookupError } = await admin.from("push_subscriptions")
          .select("id,user_id").eq("endpoint", subscription.endpoint).maybeSingle();
        if (lookupError) throw lookupError;
        if (existing && existing.user_id !== userId) {
          return NextResponse.json({ error: "Cet appareil est déjà associé à un autre compte." }, { status: 409 });
        }
        const keys = { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth };
        const { error } = existing
          ? await admin.from("push_subscriptions").update(keys).eq("id", existing.id).eq("user_id", userId)
          : await admin.from("push_subscriptions").insert({ user_id: userId, endpoint: subscription.endpoint, ...keys });
        if (error) throw error;
        const { error: preferenceError } = await admin.from("notification_settings")
          .upsert({ user_id: userId, push_enabled: true }, { onConflict: "user_id" });
        if (preferenceError) throw preferenceError;
      }
      return NextResponse.json({ ok: true, preview, unreadCount: await countUnread(userId) });
    }

    if (body.action === "test") {
      // Un test volontaire, limité à un par minute et à l'appareil appelant.
      // Le test crée une seule vraie notification non lue sur le compte connecté.
      const module = isNotificationModule(body.module) ? body.module : "pro";
      const mode = normalizeMode(body.mode);
      const theme = moduleTheme(module);
      const notice: Notice = {
        type: "debug",
        ref_key: `app-badge-test-${Math.floor(Date.now() / 60000)}-${module}`,
        title: "Notification de test",
        message: `Ceci est une notification de démonstration du module ${theme.label}. Appuie pour ouvrir le module.`,
        moduleHint: module,
      };
      const since = new Date(Date.now() - 60000).toISOString();
      const { count, error: recentError } = await admin.from("notifications")
        .select("id", { count: "exact", head: true }).eq("user_id", userId)
        .eq("type", "debug").like("ref_key", "app-badge-test-%").gte("created_at", since);
      if (recentError) throw recentError;
      if (count) return NextResponse.json({ error: "Attends une minute avant de lancer un autre test." }, { status: 429 });
      after(async () => {
        try {
          await new Promise((resolve) => setTimeout(resolve, 8000));
          // Revalidation après l'attente, pour éviter de créer plusieurs tests simultanés.
          const { count: pendingCount, error: pendingError } = await admin.from("notifications")
            .select("id", { count: "exact", head: true }).eq("user_id", userId)
            .eq("type", "debug").like("ref_key", "app-badge-test-%").gte("created_at", since);
          if (pendingError || pendingCount) return;
          const { error: insertError } = await admin.from("notifications").insert({
            user_id: userId, type: notice.type, ref_key: notice.ref_key,
            title: notice.title, message: notice.message, read: false,
          });
          if (insertError) throw insertError;
          await sendBadgeTest(userId, subscription, notice, mode);
        } catch { console.warn("[notifications] test non livré"); }
      });
      return NextResponse.json({ ok: true, scheduled: true });
    }

    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (reason) {
    console.warn("[notifications] device:", (reason as { statusCode?: number })?.statusCode || "error");
    return NextResponse.json({ error: "Échec de l'opération. Vérifie les réglages de notification et réessaie." }, { status: 500 });
  }
}
