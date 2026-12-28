import { create } from "zustand";
import { supabase } from "@/lib/supabase/client";
import { useAuthStore } from "./authStore";
import { announceNotificationsChanged } from "@/lib/notifications/appBadge";

export type Notification = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  ref_key?: string;
  created_at?: string;
};

type NotificationState = {
  notifications: Notification[];
  unreadCount: number;

  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<boolean>;
  subscribeRealtime: () => void;
  unsubscribeRealtime: () => void;
};

let channel: ReturnType<typeof supabase.channel> | null = null;

export const useNotificationStore = create<NotificationState>((set, get) => ({

  notifications: [],
  unreadCount: 0,

  /* ============================
     FETCH INITIAL DATA
  =============================*/
  fetchNotifications: async () => {
    const user = useAuthStore.getState().user;
    if (!user) {
      console.warn("⚠️ fetchNotifications: No user authenticated");
      return;
    }

    try {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("❌ Error fetching notifications:", error);
        return;
      }

      if (useAuthStore.getState().user?.id !== user.id) return;
      set({
        notifications: data || [],
        unreadCount: data?.filter(n => !n.read).length || 0
      });
    } catch (err) {
      console.error("❌ Unexpected error fetching notifications:", err);
    }
  },

  /* ============================
     MARK AS READ
  =============================*/
  markAsRead: async (id) => {
    const user = useAuthStore.getState().user;
    if (!user) return;
    const { error } = await supabase
      .from("notifications")
      .update({ read: true })
      .eq("id", id)
      .eq("user_id", user.id);
    if (error || useAuthStore.getState().user?.id !== user.id) return;
    set((state) => {
      const updated = state.notifications.map(n =>
        n.id === id ? { ...n, read: true } : n
      );

      return {
        notifications: updated,
        unreadCount: updated.filter(n => !n.read).length
      };
    });
    announceNotificationsChanged();
  },

  markAllAsRead: async () => {
    const user = useAuthStore.getState().user;
    if (!user) return false;
    const { error } = await supabase.from("notifications")
      .update({ read: true }).eq("user_id", user.id).eq("read", false);
    if (error || useAuthStore.getState().user?.id !== user.id) return false;
    await get().fetchNotifications();
    announceNotificationsChanged();
    return true;
  },

  /* ============================
     REALTIME SUBSCRIBE SAFE
  =============================*/
  subscribeRealtime: () => {

    const user = useAuthStore.getState().user;
    if (!user) return;

    // 🔥 Protection totale multi subscribe
    if (channel) return;

    channel = supabase
      .channel(`notifications-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {

          set((state) => {

            // 🔥 Protection anti doublon
            if (state.notifications.some(n => n.id === payload.new.id)) {
              return state;
            }

            const updated = [payload.new as Notification, ...state.notifications];

            return {
              notifications: updated,
              unreadCount: updated.filter(n => !n.read).length
            };
          });

        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          set((state) => {
            const updated = state.notifications.map(n =>
              n.id === payload.new.id ? (payload.new as Notification) : n
            );
            return {
              notifications: updated,
              unreadCount: updated.filter(n => !n.read).length
            };
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          set((state) => {
            const updated = state.notifications.filter(n => n.id !== payload.old.id);
            return {
              notifications: updated,
              unreadCount: updated.filter(n => !n.read).length
            };
          });
        }
      )
      .subscribe();
  },

  /* ============================
     CLEANUP (IMPORTANT)
  =============================*/
  unsubscribeRealtime: () => {
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
  },

}));
