// Planification des sessions : calculs purs (testables) tenant compte du fuseau horaire.

export type ScheduleSettings = {
  enabled: boolean;
  mode: 'intensive' | 'standard' | 'flexible';
  timezone: string;
  start_time: string;
  end_time: string;
  interval_minutes: number;
  days_of_week: number[];
  lunch_start: string;
  lunch_end: string;
  unavailable: { from: string; to: string }[];
  paused_until: string | null;
  snooze_until: string | null;
};

export type LocalTime = { date: string; minutes: number; isoDow: number };

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function getLocalTime(now: Date, timeZone: string): LocalTime {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return getLocalTime(now, 'Europe/Paris');
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const dowMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    isoDow: dowMap[get('weekday')] || 1,
  };
}

// Numéro de jour du programme (1 = jour de démarrage) ; peut dépasser la durée du programme.
export function programDayNumber(startDate: string, localDate: string): number {
  const diff = Date.parse(`${localDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`);
  return Math.floor(diff / 86_400_000) + 1;
}

export type SlotDecision =
  | { due: true; slotKey: string; slotStartMinutes: number }
  | { due: false; reason: string };

// Pause, report global ou période d'indisponibilité : bloque toute sollicitation.
export function blockedReason(s: ScheduleSettings, now: Date): string | null {
  if (!s.enabled) return 'disabled';
  if (s.paused_until && new Date(s.paused_until) > now) return 'paused';
  if (s.snooze_until && new Date(s.snooze_until) > now) return 'snoozed';
  const nowMs = now.getTime();
  for (const range of s.unavailable || []) {
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    if (!Number.isNaN(from) && !Number.isNaN(to) && nowMs >= from && nowMs <= to) return 'unavailable';
  }
  return null;
}

// Détermine si un créneau de notification est dû à l'instant `now`.
// Le créneau est identifié par une clé unique (date locale + index), ce qui évite les doublons
// même si le cron s'exécute plusieurs fois par créneau.
export function computeDueSlot(s: ScheduleSettings, now: Date): SlotDecision {
  if (!s.enabled) return { due: false, reason: 'disabled' };
  if (s.paused_until && new Date(s.paused_until) > now) return { due: false, reason: 'paused' };
  if (s.snooze_until && new Date(s.snooze_until) > now) return { due: false, reason: 'snoozed' };

  const local = getLocalTime(now, s.timezone);
  if (!s.days_of_week.includes(local.isoDow)) return { due: false, reason: 'day-off' };

  const start = toMinutes(s.start_time);
  const end = toMinutes(s.end_time);
  if (local.minutes < start || local.minutes > end) return { due: false, reason: 'outside-window' };

  const interval = Math.max(15, s.interval_minutes);
  const slotIndex = Math.floor((local.minutes - start) / interval);
  const slotStart = start + slotIndex * interval;

  const lunchStart = toMinutes(s.lunch_start);
  const lunchEnd = toMinutes(s.lunch_end);
  if (lunchEnd > lunchStart && slotStart >= lunchStart && slotStart < lunchEnd) {
    return { due: false, reason: 'lunch' };
  }

  const nowMs = now.getTime();
  for (const range of s.unavailable || []) {
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    if (!Number.isNaN(from) && !Number.isNaN(to) && nowMs >= from && nowMs <= to) {
      return { due: false, reason: 'unavailable' };
    }
  }

  return { due: true, slotKey: `${local.date}-${slotIndex}`, slotStartMinutes: slotStart };
}

export function modeDefaults(mode: 'intensive' | 'standard' | 'flexible') {
  if (mode === 'intensive') return { interval_minutes: 30 };
  if (mode === 'standard') return { interval_minutes: 60 };
  return { interval_minutes: 180 };
}
