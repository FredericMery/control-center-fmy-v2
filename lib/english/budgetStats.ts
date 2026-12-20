// Agrégation du budget English Coach : pur (aucun import, aucun appel IA), testable sous Node.
// Dépense = lignes ai_usage_logs « english:% » de nature mesurée, estimée ou historique (null). Les réservations
// (table dédiée) et les montants facturés (rapprochement) ne sont JAMAIS additionnés à ces lignes.

export type UsageRow = {
  created_at: string;
  cost_estimate: number | string | null;
  service: string;
  feature?: string | null;
  model?: string | null;
  session_id?: string | null;
  cost_kind?: string | null;
};
export type SessionRow = { id: string; kind: string; status: string; duration_sec: number | null; speaking_sec: number | null; created_at: string; title?: string | null };

export type Group = 'conversation' | 'bilan' | 'quiz' | 'transcription' | 'audio' | 'chat' | 'autre';
export const GROUP_LABELS: Record<Group, string> = {
  conversation: 'Conversations vocales',
  bilan: 'Bilans',
  quiz: 'Quiz',
  transcription: 'Transcriptions',
  audio: 'Lectures audio',
  chat: 'Échanges texte',
  autre: 'Autres',
};
const VOICE_KINDS = new Set(['conversation', 'scenario', 'daily_summary', 'assessment', 'final_assessment']);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export const serviceName = (row: Pick<UsageRow, 'service'>) => String(row.service || '').replace(/^english:/, '');

export function groupOf(row: UsageRow): Group {
  const svc = serviceName(row);
  const head = svc.split(':')[0];
  const f = (head === 'sweep' || head === 'sweep-reversal' ? row.feature || '' : head).toLowerCase();
  if (f === 'realtime' || f.startsWith('rt-') || f === 'rt') return 'conversation';
  if (f.startsWith('quiz')) return 'quiz';
  if (f === 'report' || f === 'assessment' || f === 'daily-report') return 'bilan';
  if (f === 'stt') return 'transcription';
  if (f === 'tts') return 'audio';
  if (f === 'chat') return 'chat';
  return 'autre';
}

export function sessionIdOf(row: UsageRow): string | null {
  if (row.session_id) return row.session_id;
  const m = serviceName(row).match(UUID);
  return m ? m[0].toLowerCase() : null;
}

export const isSpent = (row: UsageRow) => row.cost_kind == null || row.cost_kind === 'measured' || row.cost_kind === 'estimated';
const cost = (row: UsageRow) => Number(row.cost_estimate) || 0;
const round = (n: number, d = 4) => Number(n.toFixed(d));

export function parisDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export type RangeKey = 'today' | 'yesterday' | '7d' | '15d' | '30d' | 'program' | 'custom' | 'all';
export function resolveRange(key: RangeKey, today: string, program: { start: string } | null, custom?: { from?: string; to?: string }, first?: string) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  switch (key) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: addDays(today, -1), to: addDays(today, -1) };
    case '7d': return { from: addDays(today, -6), to: today };
    case '15d': return { from: addDays(today, -14), to: today };
    case '30d': return { from: addDays(today, -29), to: today };
    case 'program': return { from: program?.start || addDays(today, -14), to: today };
    case 'custom': {
      const from = custom?.from && iso.test(custom.from) ? custom.from : addDays(today, -6);
      const to = custom?.to && iso.test(custom.to) ? custom.to : today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
    default: return { from: first || today, to: today };
  }
}

export type Input = {
  rows: UsageRow[];
  sessions: SessionRow[];
  today: string;
  range: { from: string; to: string };
  limits: { daily: number; program: number; target: number; alertPct: number; enforced: boolean };
  program: { start: string; days: number } | null;
  reservedActive: number;
  billed: { period_start: string; period_end: string; billed_usd: number; note?: string | null }[];
};

type DayAgg = {
  date: string; sessions: number; conversations: number; quizzes: number; learningSec: number; voiceSec: number;
  costConversation: number; costOther: number; cost: number; costPerMin: number | null; cumulative: number;
};

export function buildBudgetReport(inp: Input) {
  const spent = inp.rows.filter(isSpent);
  const sessById = new Map(inp.sessions.map((s) => [s.id.toLowerCase(), s]));
  const completed = inp.sessions.filter((s) => s.status === 'completed');

  const costBy = (pred: (r: UsageRow) => boolean) => spent.filter(pred).reduce((t, r) => t + cost(r), 0);
  const dayOf = (r: UsageRow) => parisDate(r.created_at);
  const yesterday = addDays(inp.today, -1);
  const programStart = inp.program?.start || null;

  const firstUse = spent.length ? spent.map(dayOf).sort()[0] : null;
  const totals = {
    today: round(costBy((r) => dayOf(r) === inp.today)),
    yesterday: round(costBy((r) => dayOf(r) === yesterday)),
    program: programStart ? round(costBy((r) => dayOf(r) >= programStart)) : null,
    sinceFirstUse: round(costBy(() => true)),
    firstUse,
  };

  // Temps : séances terminées par jour (Paris).
  const sessDay = (s: SessionRow) => parisDate(s.created_at);
  const days = new Map<string, DayAgg>();
  const day = (date: string): DayAgg => {
    let d = days.get(date);
    if (!d) days.set(date, (d = { date, sessions: 0, conversations: 0, quizzes: 0, learningSec: 0, voiceSec: 0, costConversation: 0, costOther: 0, cost: 0, costPerMin: null, cumulative: 0 }));
    return d;
  };
  for (const s of completed) {
    const d = day(sessDay(s));
    d.sessions += 1;
    d.learningSec += s.duration_sec || 0;
    if (s.kind === 'quiz') d.quizzes += 1;
    if (VOICE_KINDS.has(s.kind)) {
      d.conversations += 1;
      d.voiceSec += s.duration_sec || 0;
    }
  }
  for (const r of spent) {
    const d = day(dayOf(r));
    const g = groupOf(r);
    d.cost += cost(r);
    if (g === 'conversation') d.costConversation += cost(r);
    else d.costOther += cost(r);
  }
  const allDays = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  let cum = 0;
  for (const d of allDays) {
    cum += d.cost;
    d.cumulative = round(cum);
    d.cost = round(d.cost);
    d.costConversation = round(d.costConversation);
    d.costOther = round(d.costOther);
    d.costPerMin = d.learningSec >= 60 ? round(d.cost / (d.learningSec / 60), 4) : null;
  }
  const history = allDays.filter((d) => d.date >= inp.range.from && d.date <= inp.range.to);

  // Coûts unitaires pondérés : total des coûts / total des durées (jamais une moyenne de moyennes).
  const costBySession = new Map<string, Record<Group, number>>();
  let unlinked = 0;
  for (const r of spent) {
    const sid = sessionIdOf(r);
    if (!sid || !sessById.has(sid)) {
      unlinked += cost(r);
      continue;
    }
    const cur = costBySession.get(sid) || ({ conversation: 0, bilan: 0, quiz: 0, transcription: 0, audio: 0, chat: 0, autre: 0 } as Record<Group, number>);
    cur[groupOf(r)] += cost(r);
    costBySession.set(sid, cur);
  }
  let voiceCost = 0, voiceSec = 0, voiceSessions = 0, linkedCost = 0, linkedSessions = 0;
  const suspect: { id: string; kind: string; durationSec: number; costUsd: number }[] = [];
  for (const [sid, c] of costBySession) {
    const s = sessById.get(sid)!;
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    linkedCost += total;
    linkedSessions += 1;
    if (c.conversation > 0) {
      voiceCost += c.conversation;
      voiceSec += s.duration_sec || 0;
      voiceSessions += 1;
      if ((s.duration_sec || 0) >= 90 && c.conversation / ((s.duration_sec || 1) / 60) < 0.005) {
        suspect.push({ id: sid, kind: s.kind, durationSec: s.duration_sec || 0, costUsd: round(c.conversation, 6) });
      }
    }
  }
  const countPos = (g: Group) => spent.filter((r) => groupOf(r) === g && cost(r) > 0).length;
  const groupCost = (g: Group) => costBy((r) => groupOf(r) === g);
  const quizSessions = [...costBySession.entries()].filter(([, c]) => c.quiz > 0);
  const bilanRows = countPos('bilan');
  const learningDays = new Set(completed.map(sessDay)).size;
  const effectiveSec = completed.reduce((t, s) => t + (s.duration_sec || 0), 0);
  const per = (a: number, b: number) => (b > 0 ? round(a / b, 4) : null);

  const unit = {
    voiceMinute: per(voiceCost, voiceSec / 60),
    conversation: per(voiceCost, voiceSessions),
    session: per(linkedCost, linkedSessions),
    bilan: per(groupCost('bilan'), bilanRows),
    quiz: per(quizSessions.reduce((t, [, c]) => t + c.quiz, 0), quizSessions.length),
    transcription: per(groupCost('transcription'), countPos('transcription')),
    audio: per(groupCost('audio'), countPos('audio')),
    learningDay: per(totals.sinceFirstUse, learningDays),
    effectiveMinute: per(totals.sinceFirstUse, effectiveSec / 60),
    voiceMinutesObserved: round(voiceSec / 60, 1),
    effectiveMinutes: round(effectiveSec / 60, 1),
  };

  const byGroup: Record<string, number> = {};
  const byModel: Record<string, number> = {};
  for (const r of spent) {
    if (dayOf(r) < inp.range.from || dayOf(r) > inp.range.to) continue;
    const g = GROUP_LABELS[groupOf(r)];
    byGroup[g] = round((byGroup[g] || 0) + cost(r), 6);
    const m = r.model || (serviceName(r).startsWith('rt-') ? 'realtime (historique)' : 'inconnu');
    byModel[m] = round((byModel[m] || 0) + cost(r), 6);
  }

  // Projection : rythme moyen du programme × durée totale (comme la fonction SQL), jours restants et moyenne disponible.
  let projection: null | { elapsedDays: number; daysLeft: number; projectedUsd: number; avgRemainingPerDay: number | null; pctOfBudget: number; pctOfTarget: number } = null;
  if (inp.program && totals.program !== null) {
    const elapsed = Math.max(1, daysBetween(inp.program.start, inp.today) + 1);
    const daysLeft = Math.max(0, inp.program.days - elapsed);
    const remaining = inp.limits.program - totals.program - inp.reservedActive;
    projection = {
      elapsedDays: elapsed,
      daysLeft,
      projectedUsd: round((totals.program / elapsed) * inp.program.days, 2),
      avgRemainingPerDay: daysLeft > 0 ? round(Math.max(0, remaining) / daysLeft, 2) : null,
      pctOfBudget: round((totals.program / Math.max(inp.limits.program, 0.01)) * 100, 1),
      pctOfTarget: round((totals.program / Math.max(inp.limits.target, 0.01)) * 100, 1),
    };
  }

  // Courbe cumulée / projection sur toute la durée du programme.
  const curve: { date: string; cumulative: number | null; projected: number | null }[] = [];
  if (inp.program && projection) {
    const perDay = totals.program! / projection.elapsedDays;
    for (let i = 0; i < inp.program.days; i++) {
      const date = addDays(inp.program.start, i);
      const real = allDays.filter((d) => d.date >= inp.program!.start && d.date <= date).reduce((t, d) => t + d.cost, 0);
      curve.push({ date, cumulative: date <= inp.today ? round(real) : null, projected: round(perDay * (i + 1), 2) });
    }
  }

  const quality = {
    unlinkedCostUsd: round(unlinked, 4),
    legacyRows: spent.filter((r) => r.cost_kind == null).length,
    suspectSessions: suspect,
    note: 'Les lignes historiques (nature inconnue) et les coûts sans session rattachée sont inclus dans les totaux mais exclus des moyennes par session.',
  };

  return {
    totals,
    limits: inp.limits,
    reservedActive: round(inp.reservedActive, 4),
    availableDaily: round(inp.limits.daily - totals.today - inp.reservedActive, 4),
    availableProgram: inp.program && totals.program !== null ? round(inp.limits.program - totals.program - inp.reservedActive, 4) : null,
    projection,
    unit,
    history,
    byGroup,
    byModel,
    curve,
    quality,
    billed: inp.billed,
  };
}

// Détail d'une journée : une ligne par session avec ses coûts par poste.
export function buildDayDetail(date: string, rows: UsageRow[], sessions: SessionRow[]) {
  const spent = rows.filter((r) => isSpent(r) && parisDate(r.created_at) === date);
  const sessById = new Map(sessions.map((s) => [s.id.toLowerCase(), s]));
  const bySession = new Map<string, { id: string | null; kind: string; title: string; durationSec: number; speakingSec: number; costs: Record<string, number>; total: number }>();
  for (const r of spent) {
    const sid = sessionIdOf(r);
    const key = sid && sessById.has(sid) ? sid : 'none';
    let e = bySession.get(key);
    if (!e) {
      const s = key === 'none' ? null : sessById.get(key)!;
      e = { id: s ? s.id : null, kind: s ? s.kind : 'autre', title: s?.title || (s ? s.kind : 'Coûts non rattachés à une session'), durationSec: s?.duration_sec || 0, speakingSec: s?.speaking_sec || 0, costs: {}, total: 0 };
      bySession.set(key, e);
    }
    const label = GROUP_LABELS[groupOf(r)];
    e.costs[label] = round((e.costs[label] || 0) + cost(r), 6);
    e.total = round(e.total + cost(r), 6);
  }
  return [...bySession.values()].sort((a, b) => b.total - a.total);
}

export type LimitsInput = { daily_budget_usd?: unknown; program_budget_usd?: unknown; program_budget_target_usd?: unknown; program_alert_pct?: unknown; program_budget_enforced?: unknown };
// Validation stricte des paramètres budgétaires : valeurs explicites uniquement, bornes de cohérence.
export function validateLimits(input: LimitsInput): { ok: true; patch: Record<string, number | boolean> } | { ok: false; error: string } {
  const patch: Record<string, number | boolean> = {};
  const num = (k: keyof LimitsInput, min: number, max: number) => {
    if (input[k] === undefined) return null;
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n < min || n > max) return `Valeur invalide pour ${String(k)}`;
    patch[k] = Math.round(n * 100) / 100;
    return null;
  };
  const errors = [num('daily_budget_usd', 0.1, 100), num('program_budget_usd', 1, 1000), num('program_budget_target_usd', 1, 1000), num('program_alert_pct', 1, 100)].filter(Boolean);
  if (errors.length) return { ok: false, error: String(errors[0]) };
  if (input.program_budget_enforced !== undefined) {
    if (typeof input.program_budget_enforced !== 'boolean') return { ok: false, error: 'program_budget_enforced doit être booléen' };
    patch.program_budget_enforced = input.program_budget_enforced;
  }
  if (typeof patch.program_budget_target_usd === 'number' && typeof patch.program_budget_usd === 'number' && patch.program_budget_target_usd > patch.program_budget_usd) {
    return { ok: false, error: "L'objectif ne peut pas dépasser le plafond du programme." };
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: 'Aucune modification' };
  return { ok: true, patch };
}
