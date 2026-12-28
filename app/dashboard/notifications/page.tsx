"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { describeNotice, taskReference, type NotificationModule } from "@/lib/notifications/presentation";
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
  const [taskTypes, setTaskTypes] = useState<Record<string, string>>({});
  const [moduleFilter, setModuleFilter] = useState<NotificationModule | "all">("all");
  const refIds = useMemo(() => Array.from(new Set(notifications.filter(notif => notif.user_id === user?.id).map(taskReference).filter((id): id is string => Boolean(id)))).sort().join(","), [notifications, user?.id]);

  useEffect(() => {
    // Only fetch notifications when auth is ready and user exists
    if (!loading && user) {
      fetchNotifications();
    }
  }, [user, loading, fetchNotifications]);

  useEffect(() => {
    if (!user?.id || !refIds) { setTaskTypes({}); return; }
    let active = true;
    const ids = refIds.split(",");
    const loadTaskTypes = async () => {
      const pairs: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 100) {
        const { data } = await supabase.from("tasks").select("id,type").eq("user_id", user.id).in("id", ids.slice(i, i + 100));
        for (const task of data || []) pairs[task.id] = task.type;
      }
      if (active) setTaskTypes(pairs);
    };
    void loadTaskTypes();
    return () => { active = false; };
  }, [user?.id, refIds]);

  const rows = useMemo(() => notifications.filter(notif => notif.user_id === user?.id).map(notif => ({ notif,
    theme: describeNotice(notif, taskTypes[taskReference(notif) || ""]) })), [notifications, taskTypes, user?.id]);
  const modules = useMemo(() => Array.from(new Map(rows.map(row => [row.theme.module, row.theme])).values()), [rows]);
  const validFilter = moduleFilter === "all" || modules.some(theme => theme.module === moduleFilter) ? moduleFilter : "all";
  const visibleRows = validFilter === "all" ? rows : rows.filter(row => row.theme.module === validFilter);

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

      {modules.length > 1 && <div className="mb-5 flex flex-wrap gap-2" aria-label="Filtrer par module">
        <button type="button" onClick={() => setModuleFilter("all")} aria-pressed={validFilter === "all"} className="rounded-full border border-white/15 px-3 py-1.5 text-xs">Toutes</button>
        {modules.map(theme => <button key={theme.module} type="button" onClick={() => setModuleFilter(theme.module)}
          aria-pressed={validFilter === theme.module}
          className="rounded-full border px-3 py-1.5 text-xs"
          style={{ color: theme.accent, borderColor: theme.accent + (validFilter === theme.module ? "AA" : "35"), backgroundColor: validFilter === theme.module ? theme.accent + "22" : "transparent" }}>
          {theme.label}
        </button>)}
      </div>}
      <div className="space-y-3 max-w-2xl">
        {visibleRows.map(({ notif, theme }) => (
          <article key={notif.id} className="rounded-2xl border border-l-[3px] p-4 sm:p-5"
            style={{ "--notification-accent": theme.accent, borderColor: theme.accent + "29",
              borderLeftColor: theme.accent, background: notif.read ? "rgba(255,255,255,.025)" : `linear-gradient(115deg,${theme.accent}18,#101720 70%)` } as CSSProperties}>
            <div className="flex items-start gap-3">
              <div aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: theme.accent + "20", color: theme.accent }}>
                <img src={theme.icon} alt="" className="h-7 w-7 rounded-lg" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: theme.accent }}>{theme.label}</span>
                  {!notif.read && <span className="h-2 w-2 shrink-0 rounded-full" aria-label="Non lue" style={{ backgroundColor: theme.accent }} />}
                </div>
                <h2 className="mt-1 text-sm font-medium text-slate-100">{notif.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{notif.message}</p>
                {notif.created_at && <time className="mt-1 block text-xs text-slate-500">{new Date(notif.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time>}
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                  {theme.href !== "/dashboard/notifications" && (
                    <Link href={theme.href} className="font-medium underline underline-offset-4" style={{ color: theme.accent }}>
                      {theme.exact ? "Ouvrir la tâche" : `Ouvrir ${theme.label}`}
                    </Link>
                  )}
                  {!notif.read && <button type="button" onClick={() => void markAsRead(notif.id)} className="text-slate-300 underline underline-offset-4">{t('notifications.markRead')}</button>}
                </div>
              </div>
            </div>
          </article>
        ))}
        {validFilter !== "all" && visibleRows.length === 0 && <p className="text-sm text-slate-400">Aucune notification pour ce module.</p>}

      </div>
    </div>
  );
}
