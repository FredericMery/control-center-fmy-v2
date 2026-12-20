// Décisions pédagogiques déterministes (« le code décide, l'IA rédige »). Module pur, sans import.

export type MistakeLite = { rule?: string | null; category?: string | null; corrected?: string | null; occurrences?: number | null };
export type GrammarLite = { topic: string; mastery: number };

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Difficultés récurrentes : règles les plus répétées (au moins 2 occurrences), classées par fréquence.
export function deriveDifficulties(mistakes: MistakeLite[], limit = 4): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const m of mistakes) {
    const label = String(m.rule || m.category || '').trim();
    const key = norm(label);
    if (!key) continue;
    const n = Math.max(1, Number(m.occurrences) || 1);
    const cur = counts.get(key);
    counts.set(key, { label: cur?.label || label, n: (cur?.n || 0) + n });
  }
  return [...counts.values()]
    .filter((c) => c.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, limit)
    .map((c) => c.label.slice(0, 80));
}

// Une erreur est considérée résolue quand le point de grammaire associé est solidement maîtrisé (≥ 80).
export function mistakeIsResolved(mistake: MistakeLite, grammar: GrammarLite[], threshold = 80): boolean {
  const rule = norm(mistake.rule);
  if (!rule) return false;
  return grammar.some((g) => {
    const topic = norm(g.topic);
    return topic && g.mastery >= threshold && (topic === rule || rule.includes(topic) || topic.includes(rule));
  });
}

export type FocusInput = {
  difficulties: string[];
  weakTopics: string[];
  dueCount: number;
  proTopics: string[];
  daysLeft: number;
};

// Consigne de la prochaine séance, sans appel IA : priorité aux révisions dues, puis difficultés, puis univers pro.
export function buildTomorrowFocus(i: FocusInput): string | null {
  const parts: string[] = [];
  if (i.dueCount >= 6) parts.push(`${i.dueCount} expressions à réviser : commencer par une courte révision`);
  else if (i.dueCount > 0) parts.push(`réintroduire ${i.dueCount} expression(s) à revoir`);
  const focus = [...i.difficulties, ...i.weakTopics.filter((t) => !i.difficulties.includes(t))].slice(0, 2);
  if (focus.length) parts.push(`travailler : ${focus.join(' ; ')}`);
  if (i.proTopics.length) parts.push(`mise en situation professionnelle : ${i.proTopics[0]}`);
  if (i.daysLeft <= 2 && i.daysLeft >= 0) parts.push('consolider avant la fin du programme');
  return parts.length ? parts.join(' — ').slice(0, 300) : null;
}

// Part des révisions de maîtrise (3, 7, 14 jours) : jalons du programme intensif.
export const REVIEW_DAYS = [3, 7, 14] as const;
export function reviewMilestone(dayNumber: number): number | null {
  return (REVIEW_DAYS as readonly number[]).includes(dayNumber) ? dayNumber : null;
}
