import { create } from "zustand";
import { supabase } from "@/lib/supabase/client";
import { useAuthStore } from "./authStore";
import { announceNotificationsChanged } from "@/lib/notifications/appBadge";
import { countUnreadByModule, emptyModuleCounts, taskReference, type ModuleCounts } from "@/lib/notifications/presentation";

export type Notification = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  ref_key?: string | null;
  created_at?: string;
};

type NotificationState = {
  // La boîte de réception contient uniquement des notifications non lues.
  notifications: Notification[];
  history: Notification[];
  unreadCount: number;
  moduleCounts: ModuleCounts;
  taskTypes: Record<string, string>;
  accountId: string | null;
  ready: boolean;
  error: boolean;
  historyReady: boolean;
  historyLoading: boolean;
  historyHasMore: boolean;
  historyError: boolean;
  setAccount: (userId: string | null) => void;
  invalidateUnread: () => void;
  fetchNotifications: () => Promise<void>;
  fetchHistory: (reset?: boolean) => Promise<void>;
  markAsRead: (id: string) => Promise<boolean>;
  markAsUnread: (id: string) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  subscribeRealtime: () => void;
  unsubscribeRealtime: () => void;
};

const PAGE_SIZE = 200;
const HISTORY_SIZE = 40;
let generation = 0;
let historyGeneration = 0;
let refreshing: { userId: string; generation: number; promise: Promise<void> } | null = null;
let channel: ReturnType<typeof supabase.channel> | null = null;
let channelUser: string | null = null;

const validAccount = (userId: string) => useAuthStore.getState().user?.id === userId;

function deduplicate(rows: Notification[]): Notification[] {
  return Array.from(new Map(rows.map(row => [row.id, row])).values());
}
function sortNewest(rows: Notification[]): Notification[] {
  return [...rows].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || "") || b.id.localeCompare(a.id));
}
function snapshot(rows: Notification[], userId: string, taskTypes: Record<string, string>) {
  const notifications = sortNewest(deduplicate(rows.filter(n => n.user_id === userId && n.read === false)));
  const { byModule, total } = countUnreadByModule(notifications, userId, taskTypes);
  return { notifications, unreadCount: total, moduleCounts: byModule, taskTypes };
}

async function resolveTaskTypes(rows: Notification[], userId: string) {
  const ids = [...new Set(rows.map(taskReference).filter((id): id is string => Boolean(id)))];
  const result: Record<string, string | null> = {};
  for (let i = 0; i < ids.length; i += 100) {
    const group = ids.slice(i, i + 100);
    try {
      const { data, error } = await supabase.from("tasks").select("id,type").eq("user_id", userId).in("id", group);
      if (error) continue;
      for (const id of group) result[id] = null; // Une tâche supprimée ne conserve pas une destination obsolète.
      for (const task of data || []) if (task.type === "pro" || task.type === "perso") result[task.id] = task.type;
    } catch { /* Conserver les classifications connues et réessayer au prochain rafraîchissement. */ }
  }
  return result;
}

function mergeTaskTypes(previous: Record<string, string>, updates: Record<string, string | null>) {
  const result = { ...previous };
  for (const [id, type] of Object.entries(updates)) {
    if (type === null) delete result[id]; else result[id] = type;
  }
  return result;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [], history: [], unreadCount: 0, moduleCounts: emptyModuleCounts(), taskTypes: {},
  accountId: null, ready: false, error: false,
  historyReady: false, historyLoading: false, historyHasMore: true, historyError: false,

  setAccount: (userId) => {
    if (get().accountId === userId) return;
    generation++;
    historyGeneration++;
    refreshing = null;
    if (channel && channelUser !== userId) {
      void supabase.removeChannel(channel);
      channel = null; channelUser = null;
    }
    set({
      accountId: userId, notifications: [], history: [], unreadCount: 0, moduleCounts: emptyModuleCounts(), taskTypes: {},
      ready: false, error: false, historyReady: false, historyLoading: false, historyHasMore: true, historyError: false,
    });
  },

  invalidateUnread: () => { generation++; },

  fetchNotifications: async () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) { get().setAccount(null); return; }
    get().setAccount(userId);
    const currentGeneration = generation;
    if (refreshing?.userId === userId && refreshing.generation === currentGeneration) return refreshing.promise;
    const run = async () => {
      try {
        const rows: Notification[] = [];
        // Pas de limite implicite Supabase à 1 000 lignes pour les comptes ayant beaucoup de notifications.
        for (let offset = 0; ; offset += PAGE_SIZE) {
          const { data, error } = await supabase.from("notifications").select("*")
            .eq("user_id", userId).eq("read", false)
            .order("created_at", { ascending: false }).order("id", { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < PAGE_SIZE) break;
          if (!validAccount(userId) || currentGeneration !== generation) return;
        }
        const types = await resolveTaskTypes(rows, userId);
        if (!validAccount(userId) || currentGeneration !== generation) return;
        set(state => ({ ...snapshot(rows, userId, mergeTaskTypes(state.taskTypes, types)), ready: true, error: false }));
      } catch {
        if (validAccount(userId) && currentGeneration === generation) set({ error: true });
      }
    };
    const promise = run();
    refreshing = { userId, generation: currentGeneration, promise };
    try { await promise; }
    finally { if (refreshing?.promise === promise) refreshing = null; }
  },

  fetchHistory: async (reset = true) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return;
    get().setAccount(userId);
    if (!reset && (get().historyLoading || !get().historyHasMore)) return;
    const request = ++historyGeneration;
    const offset = reset ? 0 : get().history.length;
    set({ historyLoading: true, historyError: false });
    try {
      const { data, error } = await supabase.from("notifications").select("*")
        .eq("user_id", userId).eq("read", true)
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + HISTORY_SIZE - 1);
      if (error) throw error;
      const rows: Notification[] = (data || []).filter(n => n.user_id === userId && n.read === true);
      const types = await resolveTaskTypes(rows, userId);
      if (!validAccount(userId) || request !== historyGeneration) return;
      set(state => {
        const taskTypes = mergeTaskTypes(state.taskTypes, types);
        return {
          ...snapshot(state.notifications, userId, taskTypes),
          history: sortNewest(deduplicate(reset ? rows : [...state.history, ...rows])),
          historyReady: true, historyLoading: false, historyHasMore: rows.length === HISTORY_SIZE, historyError: false,
        };
      });
    } catch {
      if (validAccount(userId) && request === historyGeneration) set({ historyLoading: false, historyError: true });
    }
  },

  markAsRead: async (id) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return false;
    try {
      const { data, error } = await supabase.from("notifications").update({ read: true })
        .eq("id", id).eq("user_id", userId).select("id").maybeSingle();
      if (error || !data || !validAccount(userId) || get().accountId !== userId) return false;
      generation++;
      historyGeneration++;
      set(state => {
        const row = state.notifications.find(n => n.id === id);
        return {
          ...snapshot(state.notifications.filter(n => n.id !== id), userId, state.taskTypes),
          history: row ? sortNewest(deduplicate([{ ...row, read: true }, ...state.history])) : state.history,
          historyLoading: false,
        };
      });
      announceNotificationsChanged();
      return true;
    } catch { return false; }
  },

  markAsUnread: async (id) => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return false;
    try {
      const { data, error } = await supabase.from("notifications").update({ read: false })
        .eq("id", id).eq("user_id", userId).select("*").maybeSingle();
      if (error || !data || !validAccount(userId) || get().accountId !== userId) return false;
      generation++;
      historyGeneration++;
      set(state => ({
        ...snapshot([...state.notifications, data as Notification], userId, state.taskTypes),
        history: state.history.filter(n => n.id !== id), historyLoading: false,
      }));
      announceNotificationsChanged();
      return true;
    } catch { return false; }
  },

  markAllAsRead: async () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) return false;
    try {
      const { error } = await supabase.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false);
      if (error || !validAccount(userId) || get().accountId !== userId) return false;
      generation++;
      historyGeneration++;
      set(state => ({
        ...snapshot([], userId, state.taskTypes), history: [], historyReady: false, historyLoading: false, historyHasMore: true,
      }));
      announceNotificationsChanged();
      void get().fetchNotifications();
      return true;
    } catch { return false; }
  },

  // Compatibilité des anciens composants : le provider global surveille déjà les changements.
  subscribeRealtime: () => {
    const userId = useAuthStore.getState().user?.id;
    if (!userId || channelUser === userId) return;
    if (channel) void supabase.removeChannel(channel);
    channelUser = userId;
    channel = supabase.channel(`notification-list-${userId}-${Date.now()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => { if (validAccount(userId)) announceNotificationsChanged(); })
      .subscribe();
  },
  unsubscribeRealtime: () => {
    if (channel) void supabase.removeChannel(channel);
    channel = null; channelUser = null;
  },
}));
