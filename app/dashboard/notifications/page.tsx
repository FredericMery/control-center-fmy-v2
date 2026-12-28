"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { describeNotice, isNotificationModule, moduleTheme, taskReference, type NotificationModule } from "@/lib/notifications/presentation";
import { useNotificationStore, type Notification } from "@/store/notificationStore";
import { useAuthStore } from "@/store/authStore";

type Filter = NotificationModule | "all";
type View = "unread" | "history";
const centerPath = "/dashboard/notifications";

function parseFilter(value: string | null): Filter {
  return value === "general" || isNotificationModule(value) ? value : "all";
}

function BellIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>;
}

function NotificationInbox() {
  const router = useRouter();
  const search = useSearchParams();
  const searchModule = parseFilter(search.get("module"));
  const userId = useAuthStore(state => state.user?.id);
  const authLoading = useAuthStore(state => state.loading);

  const {
    notifications, history, taskTypes, accountId, ready, error, unreadCount, moduleCounts,
    historyReady, historyLoading, historyHasMore, historyError,
    fetchNotifications, fetchHistory, markAsRead, markAsUnread, markAllAsRead,
  } = useNotificationStore();
  const [view, setView] = useState<View>("unread");
  const [filter, setFilter] = useState<Filter>(searchModule);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [detail, setDetail] = useState<Notification | null>(null);

  const sameAccount = Boolean(userId && userId === accountId);

  useEffect(() => {
    setFilter(searchModule);
    setView("unread");
  }, [searchModule]);

  useEffect(() => {
    if (userId && !authLoading) void fetchNotifications();
    setDetail(null);
    setActionError("");
  }, [userId, authLoading, fetchNotifications]);

  useEffect(() => {
    if (view === "history" && sameAccount) void fetchHistory(true);
  }, [view, sameAccount, fetchHistory]);

  const source = view === "unread" ? notifications : history;
  const rows = useMemo(() => sameAccount ? source
    .filter(n => n.user_id === userId && (view === "unread" ? n.read === false : n.read === true))
    .map(notif => ({ notif, theme: describeNotice(notif, taskTypes[taskReference(notif) || ""]) })) : [],
    [sameAccount, source, userId, view, taskTypes]);

  const moduleIds = useMemo(() => {
    const ids = new Set(rows.map(row => row.theme.module));
    if (filter !== "all") ids.add(filter);
    return [...ids];
  }, [rows, filter]);
  const visibleRows = filter === "all" ? rows : rows.filter(row => row.theme.module === filter);
  const loaded = sameAccount && (view === "unread" ? ready : historyReady);
  const failed = view === "unread" ? error : historyError;

  const openNotice = async (notif: Notification, href: string) => {
    if (busy) return;
    if (notif.read) {
      if (href !== centerPath) router.push(href);
      else setDetail(notif);
      return;
    }
    setBusy(notif.id);
    setActionError("");
    try {
      if (!await markAsRead(notif.id)) {
        setActionError("Impossible de marquer cette notification comme lue. Réessaie.");
        return;
      }
      // La notification est bien enregistrée comme lue avant de quitter la page.
      if (href !== centerPath) router.push(href);
      else setDetail({ ...notif, read: true });
    } catch { setActionError("Impossible d’ouvrir cette notification. Réessaie."); }
    finally { setBusy(null); }
  };

  const mark = async (notif: Notification, read: boolean) => {
    if (busy) return;
    setBusy(notif.id);
    setActionError("");
    try {
      const ok = read ? await markAsRead(notif.id) : await markAsUnread(notif.id);
      if (!ok) setActionError("Impossible de modifier l’état de cette notification.");
      else if (!read) void fetchHistory(true);
    } catch { setActionError("Impossible de modifier l’état de cette notification."); }
    finally { setBusy(null); }
  };

  const markAll = async () => {
    if (busy) return;
    setBusy("all");
    setActionError("");
    try {
      if (!await markAllAsRead()) setActionError("Impossible de marquer toutes les notifications comme lues.");
    } catch { setActionError("Impossible de marquer toutes les notifications comme lues."); }
    finally { setBusy(null); }
  };

  const count = sameAccount ? unreadCount : 0;
  return (
    <div className="min-h-full bg-[#080b12] px-4 py-6 text-slate-100 sm:px-7">
      <main className="mx-auto max-w-2xl">
        <header className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-[#8eacd140] bg-[#8eacd114] text-[#a9c8ee]"><BellIcon /></div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Notifications</h1>
              <p className="mt-1 text-xs text-slate-400">{sameAccount && ready ? (count ? `${count} non lue${count > 1 ? "s" : ""}` : "Tu es à jour") : "Boîte de réception"}</p>
            </div>
          </div>
          <button type="button" className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300"
            onClick={() => view === "unread" ? void fetchNotifications() : void fetchHistory(true)} aria-label="Actualiser les notifications">Actualiser</button>
        </header>

        <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-[#111620] p-1" role="group" aria-label="État des notifications">
          {(["unread", "history"] as const).map(item => (
            <button type="button" key={item} aria-pressed={view === item}
              onClick={() => { setView(item); setFilter("all"); setActionError(""); }}
              className={`min-h-11 rounded-xl px-2 text-sm font-medium transition-colors ${view === item ? "bg-[#8eacd11a] text-[#c3d9f4]" : "text-slate-400"}`}>
              {item === "unread" ? <span className="inline-flex items-center gap-2">Non lues{count > 0 && <span className="rounded-full bg-[#a7bdeb] px-2 py-0.5 text-xs font-semibold text-[#172131]">{count}</span>}</span> : "Historique"}
            </button>
          ))}
        </div>

        {moduleIds.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrer par module">
            <button type="button" onClick={() => setFilter("all")} aria-pressed={filter === "all"}
              className={`rounded-full border px-3 py-2 text-xs ${filter === "all" ? "border-[#8eacd177] bg-[#8eacd115] text-[#c3d9f4]" : "border-white/10 text-slate-400"}`}>Toutes</button>
            {moduleIds.map(id => {
              const theme = moduleTheme(id);
              return <button type="button" key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
                className="rounded-full border px-3 py-2 text-xs"
                style={{ color: theme.accent, borderColor: theme.accent + (filter === id ? "AA" : "35"), backgroundColor: filter === id ? theme.accent + "22" : "transparent" }}>
                {theme.label}{view === "unread" ? ` · ${moduleCounts[id]}` : ""}
              </button>;
            })}
          </div>
        )}

        {view === "unread" && filter === "all" && count > 0 && (
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={() => void markAll()} disabled={Boolean(busy)}
              className="rounded-lg border border-[#8eacd130] px-3 py-2 text-xs text-[#b6d2f3] disabled:opacity-50">Tout marquer comme lu</button>
          </div>
        )}
        {actionError && <p role="alert" className="mb-3 rounded-xl border border-rose-300/25 bg-rose-500/10 p-3 text-xs text-rose-300">{actionError}</p>}
        {failed && <p role="alert" className="mb-3 text-xs text-rose-300">Actualisation impossible. Les informations disponibles sont conservées.</p>}

        {!loaded && !failed && <p className="py-9 text-center text-sm text-slate-400" role="status">Chargement…</p>}

        {loaded && visibleRows.length === 0 && (
          <div className="rounded-3xl border border-white/10 bg-[#111620] px-5 py-10 text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#8eacd112] text-[#8eacd1]"><BellIcon /></div>
            <p className="font-medium text-slate-200">{view === "unread" ? (filter === "all" ? "Aucune notification non lue" : "Aucune notification non lue dans ce module") : "Aucune notification dans cet historique"}</p>
            {view === "unread" && filter === "all" && <button type="button" onClick={() => { setView("history"); setFilter("all"); }} className="mt-4 text-xs text-[#a7bdeb] underline underline-offset-4">Consulter l’historique</button>}
            {filter !== "all" && <button type="button" onClick={() => setFilter("all")} className="mt-4 text-xs text-[#a7bdeb] underline underline-offset-4">Voir toutes les notifications</button>}
          </div>
        )}

        <div className="space-y-3">
          {visibleRows.map(({ notif, theme }) => (
            <article key={notif.id} className="overflow-hidden rounded-2xl border border-l-[3px]"
              style={{ borderColor: theme.accent + "29", borderLeftColor: theme.accent,
                background: notif.read ? "rgba(255,255,255,.025)" : `linear-gradient(115deg,${theme.accent}18,#101720 70%)` }}>
              <button type="button" disabled={Boolean(busy)} onClick={() => void openNotice(notif, theme.href)}
                className="flex w-full items-start gap-3 p-4 text-left disabled:opacity-60 sm:p-5"
                aria-label={`Ouvrir : ${notif.title}`}>
                <img src={theme.icon} alt="" className="h-10 w-10 shrink-0 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium" style={{ color: theme.accent }}>{theme.label}</span>
                    {!notif.read && <span className="h-2 w-2 shrink-0 rounded-full" aria-label="Non lue" style={{ backgroundColor: theme.accent }} />}
                  </span>
                  <span className="mt-1 block text-sm font-semibold text-slate-100">{notif.title}</span>
                  <span className="mt-1.5 block whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-400">{notif.message}</span>
                  {notif.created_at && <time className="mt-2 block text-xs text-slate-500">{new Date(notif.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time>}
                  <span className="mt-3 flex items-center gap-1.5 text-xs font-semibold" style={{ color: theme.accent }}>
                    {busy === notif.id ? "Chargement…" : theme.exact ? "Ouvrir la tâche" : theme.href === centerPath ? "Consulter" : `Ouvrir ${theme.label}`}
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5"><path d="m6 3 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </span>
                </span>
              </button>
              <div className="flex justify-end border-t border-white/5 px-4 py-2">
                <button type="button" disabled={Boolean(busy)} onClick={() => void mark(notif, !notif.read)}
                  className="rounded-md px-2 py-1 text-xs text-slate-400 underline underline-offset-4 disabled:opacity-50">
                  {notif.read ? "Remettre en non lue" : "Marquer comme lu"}
                </button>
              </div>
            </article>
          ))}
        </div>

        {view === "history" && historyHasMore && historyReady && (
          <button type="button" disabled={historyLoading} onClick={() => void fetchHistory(false)}
            className="mt-4 w-full rounded-xl border border-white/10 bg-[#111620] py-3 text-sm text-[#a7bdeb] disabled:opacity-50">
            {historyLoading ? "Chargement…" : "Voir les notifications plus anciennes"}
          </button>
        )}

        {detail && (
          <div role="dialog" aria-modal="true" aria-labelledby="notification-detail-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5">
            <section className="w-full max-w-md rounded-3xl border border-[#8eacd140] bg-[#111620] p-5 shadow-2xl">
              <h2 id="notification-detail-title" className="text-base font-semibold">{detail.title}</h2>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{detail.message}</p>
              <button type="button" autoFocus onClick={() => setDetail(null)}
                className="mt-5 w-full rounded-xl border border-[#8eacd145] bg-[#8eacd115] py-3 text-sm text-[#c3d9f4]">Fermer</button>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default function NotificationsPage() {
  return <Suspense fallback={<div className="p-6 text-sm text-slate-400">Chargement…</div>}><NotificationInbox /></Suspense>;
}
