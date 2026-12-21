// Adaptation quotidienne du programme : décisions 100 % déterministes (aucun import, aucune IA). Module pur.

export type Signals = {
  quiz: { count: number; avgPct: number | null; byCategory: Record<string, { total: number; correct: number }> };
  sessions: { minutes: number; speakingMinutes: number; activeDays: number; daysElapsed: number; targetMinutesPerDay: number };
  vocab: { weak: string[]; weakCount: number; dueCount: number; masteredCount: number; total: number };
  grammar: { weak: string[]; mastered: string[] };
  difficulties: string[];
  proTopics: string[];
};
export type DayBase = { day: number; theme: string; grammar?: string };
export type Trend = 'reinforce' | 'steady' | 'accelerate';
export type Difficulty = 'easier' | 'standard' | 'harder';
export type Adaptation = {
  trend: Trend;
  difficulty: Difficulty;
  priorities: string[];
  light: boolean;
  newItems: number;
  oral: { speaking: boolean; listening: boolean };
  proTopic?: string;
  reasons: string[];
};
export type DayAdaptation = { day: number; adaptation: Adaptation; notes: string };

export const TREND_LABELS: Record<Trend, string> = { reinforce: 'Renforcement', steady: 'Rythme normal', accelerate: 'Accélération' };
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { easier: 'plus accessible', standard: 'standard', harder: 'plus exigeante' };

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const pct = (c?: { total: number; correct: number }) => (c && c.total >= 3 ? Math.round((c.correct / c.total) * 100) : null);
const related = (a: string, b: string) => {
  const x = norm(a), y = norm(b);
  return Boolean(x && y && (x === y || x.includes(y) || y.includes(x)));
};

export type Global = { trend: Trend; difficulty: Difficulty; speaking: boolean; listening: boolean; newItems: number; priorities: string[]; reasons: string[] };

export function analyse(s: Signals): Global {
  const reasons: string[] = [];
  const weakCount = s.vocab.weakCount + s.grammar.weak.length;
  const avg = s.quiz.avgPct;
  let trend: Trend = 'steady';
  if ((avg !== null && avg < 60) || weakCount >= 8 || s.vocab.dueCount >= 15) trend = 'reinforce';
  else if (avg !== null && avg >= 85 && weakCount <= 2 && s.vocab.dueCount <= 5) trend = 'accelerate';

  if (avg !== null) reasons.push(`quiz récents : ${avg}% de réussite`);
  if (s.vocab.weakCount > 0) reasons.push(`${s.vocab.weakCount} expression(s) fragile(s)`);
  if (s.vocab.dueCount >= 15) reasons.push(`${s.vocab.dueCount} révisions en retard`);
  if (s.grammar.weak.length) reasons.push(`grammaire fragile : ${s.grammar.weak.slice(0, 2).join(', ')}`);
  if (s.difficulties.length) reasons.push(`erreurs récurrentes : ${s.difficulties.slice(0, 2).join(', ')}`);

  const listenPct = pct(s.quiz.byCategory.comprehension);
  const oralPct = pct(s.quiz.byCategory.oral);
  const ratio = s.sessions.minutes > 0 ? s.sessions.speakingMinutes / s.sessions.minutes : null;
  const listening = listenPct !== null && listenPct < 60;
  const speaking = (oralPct !== null && oralPct < 60) || (ratio !== null && s.sessions.minutes >= 10 && ratio < 0.4);
  if (listening) reasons.push(`compréhension orale à renforcer (${listenPct}%)`);
  if (speaking) reasons.push('expression orale spontanée à renforcer');

  const perDay = s.sessions.daysElapsed > 0 ? s.sessions.minutes / s.sessions.daysElapsed : null;
  if (perDay !== null && s.sessions.targetMinutesPerDay > 0 && perDay < s.sessions.targetMinutesPerDay * 0.6) reasons.push(`temps réel faible (${Math.round(perDay)} min/jour) : séances courtes et ciblées`);

  const difficulty: Difficulty = trend === 'reinforce' ? 'easier' : trend === 'accelerate' ? 'harder' : 'standard';
  const newItems = trend === 'reinforce' ? 0 : trend === 'accelerate' ? 3 : 1;

  const vocabPrio = s.vocab.weak.length ? [`vocabulaire : ${s.vocab.weak.slice(0, 3).join(', ')}`] : [];
  const seen = new Set<string>();
  const priorities = [...s.difficulties, ...s.grammar.weak, ...vocabPrio].filter((p) => {
    const k = norm(p);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 6);
  return { trend, difficulty, speaking, listening, newItems, priorities, reasons };
}

// Réorganise les jours restants à partir de la trame d'origine (jamais cumulatif : on repart toujours de `days`).
export function adaptRemainingDays(days: DayBase[], s: Signals): { global: Global; days: DayAdaptation[] } {
  const g = analyse(s);
  const n = g.priorities.length;
  const out: DayAdaptation[] = days.map((d, i) => {
    const picked = n === 0 ? [] : [...new Set([g.priorities[i % n], g.priorities[(i + Math.ceil(n / 2)) % n]])];
    const acquired = d.grammar ? s.grammar.mastered.find((m) => related(m, d.grammar!)) : undefined;
    const reasons = [...g.reasons];
    if (acquired) reasons.push(`« ${d.grammar} » déjà acquis : révision légère`);
    const proTopic = s.proTopics.length ? s.proTopics[i % s.proTopics.length] : undefined;
    const adaptation: Adaptation = {
      trend: g.trend, difficulty: g.difficulty, priorities: picked, light: Boolean(acquired), newItems: acquired ? Math.min(g.newItems + 1, 3) : g.newItems,
      oral: { speaking: g.speaking, listening: g.listening }, proTopic, reasons,
    };
    return { day: d.day, adaptation, notes: buildNotes(adaptation) };
  });
  return { global: g, days: out };
}

export function buildNotes(a: Adaptation): string {
  const parts: string[] = [];
  if (a.priorities.length) parts.push(`Priorité : ${a.priorities.join(' ; ')}`);
  parts.push(`${TREND_LABELS[a.trend]}, difficulté ${DIFFICULTY_LABELS[a.difficulty]}`);
  if (a.light) parts.push('notion du jour déjà acquise : révision légère');
  if (a.oral.speaking) parts.push('plus de parole spontanée');
  if (a.oral.listening) parts.push('plus de compréhension orale');
  if (a.proTopic) parts.push(`contexte pro : ${a.proTopic}`);
  if (a.reasons.length) parts.push(`Pourquoi : ${a.reasons.slice(0, 3).join(', ')}`);
  return parts.join(' — ').slice(0, 320);
}
