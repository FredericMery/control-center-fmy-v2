export type DashboardModuleId = 'pro' | 'perso' | 'memoire' | 'expenses' | 'planning' | 'courrier' | 'emails' | 'reunions' | 'english';

// Palette officielle des modules : réutiliser accent comme couleur de thème
// dans les futurs écrans pour garder l'identité visuelle cohérente.
export const DASHBOARD_MODULE_THEMES = {
  pro: { name: 'Bleu pervenche', accent: '#A7BDEB' },
  perso: { name: 'Rose poudré', accent: '#EAB7C7' },
  memoire: { name: 'Vert sauge', accent: '#B6D1A5' },
  expenses: { name: 'Champagne', accent: '#E8CF9A' },
  planning: { name: 'Turquoise d’eau', accent: '#A8D9D0' },
  courrier: { name: 'Lavande', accent: '#CDBDEC' },
  emails: { name: 'Pêche', accent: '#E9BCAA' },
  reunions: { name: 'Bleu glacier', accent: '#A9D4EF' },
  english: { name: 'Mauve orchidée', accent: '#DDB4E4' },
} as const satisfies Record<DashboardModuleId, { name: string; accent: string }>;

export type DashboardModule = {
  id: DashboardModuleId;
  title: string;
  icon: string;
  bgColor: string;
  textColor: string;
  link: string;
};

export const DASHBOARD_MODULES: DashboardModule[] = [
  {
    id: 'pro',
    title: 'Pro',
    icon: '💼',
    bgColor: 'bg-blue-600/10',
    textColor: 'text-blue-400',
    link: '/dashboard/tasks?type=pro',
  },
  {
    id: 'perso',
    title: 'Perso',
    icon: '🎯',
    bgColor: 'bg-fuchsia-600/10',
    textColor: 'text-fuchsia-400',
    link: '/dashboard/tasks?type=perso',
  },
  {
    id: 'memoire',
    title: 'Memoire',
    icon: '📚',
    bgColor: 'bg-emerald-600/10',
    textColor: 'text-emerald-400',
    link: '/dashboard/memoire',
  },
  {
    id: 'expenses',
    title: 'Depenses',
    icon: '💰',
    bgColor: 'bg-amber-600/10',
    textColor: 'text-amber-400',
    link: '/dashboard/expenses',
  },
  {
    id: 'planning',
    title: 'Planning',
    icon: '📅',
    bgColor: 'bg-teal-600/10',
    textColor: 'text-teal-300',
    link: '/dashboard/agenda',
  },
  {
    id: 'courrier',
    title: 'Courrier',
    icon: '📬',
    bgColor: 'bg-violet-600/10',
    textColor: 'text-violet-400',
    link: '/dashboard/courrier',
  },
  {
    id: 'emails',
    title: 'Emails',
    icon: '✉️',
    bgColor: 'bg-indigo-600/10',
    textColor: 'text-indigo-300',
    link: '/dashboard/emails',
  },
  {
    id: 'reunions',
    title: 'Reunions',
    icon: '🎙️',
    bgColor: 'bg-cyan-600/10',
    textColor: 'text-cyan-300',
    link: '/dashboard/reunions',
  },
  {
    id: 'english',
    title: 'English',
    icon: '🇬🇧',
    bgColor: 'bg-violet-600/10',
    textColor: 'text-violet-300',
    link: '/dashboard/english',
  },
];

const STORAGE_KEY = 'dashboard-enabled-modules';

export function getDefaultEnabledModuleIds(): DashboardModuleId[] {
  return DASHBOARD_MODULES.map((module) => module.id);
}

export function loadEnabledDashboardModules(): DashboardModuleId[] {
  if (typeof window === 'undefined') {
    return getDefaultEnabledModuleIds();
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultEnabledModuleIds();

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return getDefaultEnabledModuleIds();

    const allowed = new Set(DASHBOARD_MODULES.map((module) => module.id));
    const filtered = parsed.filter((id): id is DashboardModuleId => typeof id === 'string' && allowed.has(id as DashboardModuleId));

    return filtered.length > 0 ? filtered : getDefaultEnabledModuleIds();
  } catch {
    return getDefaultEnabledModuleIds();
  }
}

export function saveEnabledDashboardModules(ids: DashboardModuleId[]): void {
  if (typeof window === 'undefined') return;

  const allowed = new Set(DASHBOARD_MODULES.map((module) => module.id));
  const safeIds = ids.filter((id) => allowed.has(id));

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeIds));
}
