import { create } from "zustand";
import { supabase } from "@/lib/supabase/client";
import { getAuthHeaders } from "@/lib/auth/clientSession";
import { announceNotificationsChanged } from "@/lib/notifications/appBadge";
import { useAuthStore } from "./authStore";

export type Task = {
  id: string;
  user_id: string;
  title: string;
  type: "pro" | "perso";
  status: string;
  deadline: string | null;
  archived: boolean;
  created_at?: string;
  ai_category?: string | null;
};

type TaskState = {
  tasks: Task[];
  activeType: "pro" | "perso";
  showArchived: boolean;

  fetchTasks: () => Promise<void>;
  addTask: (title: string, type: "pro" | "perso", deadline: Date | null) => Promise<void>;
  updateStatus: (id: string, status: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;

  setActiveType: (type: "pro" | "perso") => void;
  toggleArchivedView: () => void;

  subscribeRealtime: () => void;
  unsubscribeRealtime: () => void;
};

let channel: ReturnType<typeof supabase.channel> | null = null;

export const useTaskStore = create<TaskState>((set) => ({

  tasks: [],
  activeType: "pro",
  showArchived: false,

  /* ============================
     FETCH (REMPLACE TOUJOURS)
  =============================*/
  fetchTasks: async () => {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const { data, error } = await supabase
      .from("tasks")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Failed to fetch tasks:", error);
      return;
    }

    set({
      tasks: (data || []).map((t) => ({
        ...t,
        archived: t.archived === true,
      })),
    });
  },

  /* ============================
     ADD TASK
  =============================*/
  addTask: async (title, type, deadline) => {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const { data: newTask, error } = await supabase
      .from("tasks")
      .insert([
        {
          user_id: user.id,
          title,
          type,
          status: "todo",
          deadline: deadline ? deadline.toISOString() : null,
          archived: false,
        },
      ])
      .select()
      .single();

    if (error) {
      console.error("Failed to add task:", error);
      return;
    }

    if (newTask) {
      const normalizedTask: Task = {
        ...newTask,
        archived: newTask.archived === true,
      };

      set((state) => ({ tasks: [normalizedTask, ...state.tasks] }));

      // 🔔 Check for overdue tasks after adding a new task
      getAuthHeaders(false).then((headers) => fetch("/api/notifications/check-overdue", { headers }))
        .catch((err) => console.error("Failed to check overdue tasks:", err));
    }
  },

  /* ============================
     UPDATE STATUS
  =============================*/
  updateStatus: async (id, status) => {
    const archived = status === "done" ? true : false;
    
    // ⚡ Optimistic update (immédiat)
    set((state) => ({
      tasks: state.tasks.map(t =>
        t.id === id ? { ...t, status, archived } : t
      ),
    }));
    
    await supabase
      .from("tasks")
      .update({ status, archived })
      .eq("id", id);

    // 🔥 Si la tâche est "done", supprimer les notifications liées
    if (status === "done") {
      await supabase
        .from("notifications")
        .delete()
        .eq("ref_key", `deadline-${id}`);
      announceNotificationsChanged();
    }

    // 🔔 Check for overdue tasks after status update
    getAuthHeaders(false).then((headers) => fetch("/api/notifications/check-overdue", { headers }))
      .catch((err) => console.error("Failed to check overdue tasks:", err));
  },

  /* ============================
     DELETE
  =============================*/
  deleteTask: async (id) => {
    // ⚡ Optimistic update (immédiat)
    set((state) => ({
      tasks: state.tasks.filter(t => t.id !== id),
    }));
    
    await supabase
      .from("tasks")
      .delete()
      .eq("id", id);
  },

  /* ============================
     UI STATE
  =============================*/
  setActiveType: (type) => set({ activeType: type }),

  toggleArchivedView: () =>
    set((state) => ({ showArchived: !state.showArchived })),

  /* ============================
     REALTIME (INSERT + UPDATE + DELETE)
  =============================*/
  subscribeRealtime: () => {

    const user = useAuthStore.getState().user;
    if (!user) return;

    // 🔥 Nettoyage ancien channel
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }

    channel = supabase
      .channel(`tasks-${user.id}`)

      // ➕ INSERT
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "tasks",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          set((state) => {
            if (state.tasks.find(t => t.id === payload.new.id)) return state;
            return { tasks: [payload.new as Task, ...state.tasks] };
          });
        }
      )

      // 🔄 UPDATE uniquement
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tasks",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          set((state) => ({
            tasks: state.tasks.map(t =>
              t.id === payload.new.id ? payload.new as Task : t
            ),
          }));
        }
      )

      // ❌ DELETE uniquement
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "tasks",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          set((state) => ({
            tasks: state.tasks.filter(t =>
              t.id !== payload.old.id
            ),
          }));
        }
      )

      .subscribe();
  },

  unsubscribeRealtime: () => {
    if (channel) {
      supabase.removeChannel(channel);
      channel = null;
    }
  },

}));
