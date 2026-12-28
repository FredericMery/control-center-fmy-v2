"use client";

import { useEffect, useState } from "react";
import { useNotificationStore } from "@/store/notificationStore";
import { useAuthStore } from "@/store/authStore";
import { useI18n } from "@/components/providers/LanguageProvider";

export default function NotificationsPage() {
  const { t } = useI18n();

  const {
    notifications,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    unreadCount
  } = useNotificationStore();

  const { user, loading } = useAuthStore();
  const [markingAll, setMarkingAll] = useState(false);
  const [markError, setMarkError] = useState(false);

  useEffect(() => {
    // Only fetch notifications when auth is ready and user exists
    if (!loading && user) {
      fetchNotifications();
    }
  }, [user, loading, fetchNotifications]);

  return (
    <div className="min-h-screen bg-black text-white px-6 py-10">

      <h1 className="text-xl font-light mb-8">
        {t('notifications.center')}
      </h1>
      {unreadCount > 0 && (
        <button type="button" disabled={markingAll}
          onClick={async () => {
            setMarkingAll(true);
            setMarkError(false);
            try { setMarkError(!await markAllAsRead()); } catch { setMarkError(true); }
            finally { setMarkingAll(false); }
          }}
          className="mb-5 rounded-xl border border-sky-300/25 bg-sky-500/10 px-4 py-2 text-sm text-sky-200 disabled:opacity-50">
          Tout marquer comme lu
        </button>
      )}
      {markError && <p role="alert" className="mb-4 text-sm text-rose-300">Impossible de marquer les notifications comme lues.</p>}

      {loading && (
        <div className="text-gray-400">{t('common.loading')}</div>
      )}

      {!loading && notifications.length === 0 && (
        <div className="text-gray-400">{t('notifications.none')}</div>
      )}

      <div className="space-y-4 max-w-2xl">

        {notifications.map((notif) => (
          <div
            key={notif.id}
            className={`p-5 rounded-2xl ${
              notif.read
                ? "bg-white/5"
                : "bg-indigo-600/20"
            }`}
          >
            <div className="font-medium">
              {notif.title}
            </div>

            <div className="text-sm opacity-70 mt-2">
              {notif.message}
            </div>

            {!notif.read && (
              <button
                onClick={() => markAsRead(notif.id)}
                className="mt-4 text-xs underline"
              >
                {t('notifications.markRead')}
              </button>
            )}
          </div>
        ))}

      </div>
    </div>
  );
}
