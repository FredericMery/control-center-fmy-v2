"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { useNotificationStore } from "@/store/notificationStore";
import { supabase } from "@/lib/supabase/client";
import { NOTIFICATIONS_CHANGED_EVENT, syncAppBadge } from "@/lib/notifications/appBadge";

export default function AppBadgeProvider() {
  const userId = useAuthStore((state) => state.user?.id);
  const loading = useAuthStore((state) => state.loading);

  useEffect(() => {
    if (loading) return;
    useNotificationStore.getState().setAccount(userId || null);
    if (!userId) {
      void syncAppBadge(null, 0);
      return;
    }

    let disposed = false;
    let requestId = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = async () => {
      const id = ++requestId;
      // Charger la boîte de réception partagée en parallèle du compteur exact iOS.
      void useNotificationStore.getState().fetchNotifications();
      try {
        const { count, error } = await supabase.from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("read", false);
        if (!disposed && id === requestId && useAuthStore.getState().user?.id === userId && !error && count !== null) {
          await syncAppBadge(userId, count);
        }
      } catch {
        // En cas de perte réseau, conserver le dernier badge connu, sans le remettre à zéro.
      }
    };
    const schedule = () => {
      if (disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void refresh(); }, 120);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };
    const onWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === "control-center:badge-push") schedule();
    };

    const onDataChange = () => {
      if (disposed || useAuthStore.getState().user?.id !== userId) return;
      useNotificationStore.getState().invalidateUnread();
      schedule();
    };
    // Le compteur iOS reste un comptage exact côté serveur, les badges par module
    // sont issus de la même boîte non lue partagée.
    const channel = supabase.channel(`app-badge-${userId}-${Date.now()}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}`,
      }, onDataChange)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "tasks", filter: `user_id=eq.${userId}`,
      }, onDataChange)
      .subscribe((status) => { if (status === "SUBSCRIBED") schedule(); });
    const unsubscribe = useNotificationStore.subscribe((state, previous) => {
      if (state.unreadCount !== previous.unreadCount) schedule();
    });
    window.addEventListener("focus", schedule);
    window.addEventListener("online", schedule);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, schedule);
    document.addEventListener("visibilitychange", onVisible);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onWorkerMessage);
      navigator.serviceWorker.addEventListener("controllerchange", schedule);
    }
    const interval = setInterval(onVisible, 30000); // Répare les événements manqués, notamment DELETE.
    void refresh();

    return () => {
      disposed = true;
      requestId++;
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      unsubscribe();
      void supabase.removeChannel(channel);
      window.removeEventListener("focus", schedule);
      window.removeEventListener("online", schedule);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, schedule);
      document.removeEventListener("visibilitychange", onVisible);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
        navigator.serviceWorker.removeEventListener("controllerchange", schedule);
      }
    };
  }, [loading, userId]);

  return null;
}
