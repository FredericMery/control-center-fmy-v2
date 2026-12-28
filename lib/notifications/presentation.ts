import { DASHBOARD_MODULES, DASHBOARD_MODULE_THEMES, type DashboardModuleId } from "../modules/dashboardModules";

export type PushMode = "discreet" | "detailed";
export type NotificationModule = DashboardModuleId | "general";
export type Notice = {
  id?: string;
  type: string;
  title: string;
  message: string;
  ref_key?: string | null;
  moduleHint?: DashboardModuleId;
};

export const NOTIFICATION_CENTER = "/dashboard/notifications";
export const MODULE_LABELS: Record<DashboardModuleId, string> = {
  pro: "Pro", perso: "Perso", memoire: "Mémoire", expenses: "Dépenses",
  planning: "Planning", courrier: "Courrier", emails: "Emails", reunions: "Réunions", english: "English",
};

export function isNotificationModule(value: unknown): value is DashboardModuleId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DASHBOARD_MODULE_THEMES, value);
}
export function normalizeMode(value: unknown): PushMode {
  return value === "detailed" ? "detailed" : "discreet";
}
export function moduleTheme(module: NotificationModule) {
  if (module === "general") return { label: "Control Center", accent: "#8EACD1", emoji: "🔔", href: NOTIFICATION_CENTER, icon: "/icon-192.png" };
  const entry = DASHBOARD_MODULES.find(item => item.id === module)!;
  return { label: MODULE_LABELS[module], accent: DASHBOARD_MODULE_THEMES[module].accent,
    emoji: entry.icon, href: entry.link, icon: `/notification-icons/${module}.png` };
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function taskReference(notice: Pick<Notice, "type" | "ref_key">): string | null {
  const match = /^deadline-(.+)$/.exec(notice.ref_key || "");
  return match && uuid.test(match[1]) ? match[1] : null;
}

function moduleFromNotice(notice: Notice, taskType?: string): NotificationModule {
  const test = /^app-badge-test-\d+-([a-z]+)$/.exec(notice.ref_key || "");
  if (test && isNotificationModule(test[1])) return test[1];
  if (taskReference(notice)) {
    if (taskType === "pro" || taskType === "perso") return taskType;
    if (notice.moduleHint === "pro" || notice.moduleHint === "perso") return notice.moduleHint;
    return "general";
  }
  if (notice.moduleHint && isNotificationModule(notice.moduleHint)) return notice.moduleHint;
  const type = String(notice.type || "").toLowerCase();
  const key = notice.ref_key || "";
  if (type === "alias_review" || key.startsWith("alias-review-") || key.startsWith("alias-resolved-")) return "emails";
  if (type === "reunion_followup" || key.startsWith("reunion-critical-")) return "reunions";
  if (notice.type === "info" && /^Alias (ajoute|refuse)/i.test(notice.title)) return "emails";
  if (type === "tomorrow" || key.startsWith("tomorrow-")) return "planning";
  const categories: Record<string, DashboardModuleId> = {
    task_pro: "pro", task_perso: "perso", memory: "memoire", memory_reminder: "memoire",
    expense: "expenses", expense_reminder: "expenses", agenda: "planning", event_reminder: "planning",
    courrier: "courrier", mail: "courrier", email: "emails", email_received: "emails",
    reunion: "reunions", meeting: "reunions", english: "english",
  };
  return isNotificationModule(categories[type]) ? categories[type] : "general";
}

export function describeNotice(notice: Notice, taskType?: string) {
  const module = moduleFromNotice(notice, taskType);
  const theme = moduleTheme(module);
  const taskId = taskReference(notice);
  let href = theme.href;
  // Les références de tâches existantes sont conservées pour le dédoublonnage.
  if (taskId && (module === "pro" || module === "perso")) href = `${theme.href}&focus=${encodeURIComponent(taskId)}`;
  // Une synthèse multi-éléments ou une validation sans page de détail reste au module.
  // Une notification de test ne prétend jamais pointer vers une vraie fiche.
  return { module, ...theme, href, exact: Boolean(taskId && (module === "pro" || module === "perso")) };
}

function compact(value: string, max: number) {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function presentPush(notices: Notice[], mode: PushMode) {
  const first = notices[0];
  const info = first ? describeNotice(first) : moduleTheme("general");
  const single = notices.length === 1;
  const allSame = single || (notices.length > 1 && notices.every(n => describeNotice(n).label === info.label));
  const destination = single && first ? describeNotice(first).href : NOTIFICATION_CENTER;
  if (mode === "discreet") return {
    title: "Control Center", message: "Tu as de nouvelles notifications dans Control Center.",
    url: destination, icon: "/icon-192.png",
  };
  if (!single || !first) return {
    title: notices.length > 1 ? `${allSame ? info.emoji + " " + info.label + " — " : "Control Center — "}${notices.length} nouvelles notifications` : "Control Center",
    message: "Ouvre le centre de notifications pour consulter le détail.",
    url: NOTIFICATION_CENTER, icon: allSame ? info.icon : "/icon-192.png",
  };
  return {
    title: compact(`${info.emoji} ${info.label} — ${first.title.replace(/^[^\p{L}\p{N}]+/u, "")}`, 105),
    message: compact(first.message, 250),
    url: destination, icon: info.icon,
  };
}

export type ReadableNotice = Notice & { id: string; user_id: string; read: boolean };
export type ModuleCounts = Record<NotificationModule, number>;

export function emptyModuleCounts(): ModuleCounts {
  return { pro: 0, perso: 0, memoire: 0, expenses: 0, planning: 0, courrier: 0, emails: 0, reunions: 0, english: 0, general: 0 };
}

// Une notification non lue appartient à un seul module. Les notifications globales
// ou sans référence fiable restent au centre, jamais attribuées au hasard.
export function countUnreadByModule(rows: ReadableNotice[], userId: string | null, taskTypes: Record<string, string>) {
  const byModule = emptyModuleCounts();
  const seen = new Set<string>();
  if (userId) for (const notice of rows) {
    if (notice.user_id !== userId || notice.read !== false || seen.has(notice.id)) continue;
    seen.add(notice.id);
    const { module } = describeNotice(notice, taskTypes[taskReference(notice) || ""]);
    byModule[module]++;
  }
  return { byModule, total: seen.size };
}
