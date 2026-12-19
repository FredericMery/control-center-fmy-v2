// Sélecteur d'exercices : fonction pure et déterministe, aucun appel IA ni accès base.
// Principe : « le code décide, l'IA rédige ». Le résultat est expliqué en français pour l'utilisateur.

export const CATEGORIES = ['speaking', 'listening', 'writing', 'grammar'] as const;
export type Category = (typeof CATEGORIES)[number];
export type PracticeMix = Record<Category, number>;

export const DEFAULT_MIX: PracticeMix = { speaking: 50, listening: 30, writing: 10, grammar: 10 };

export const CATEGORY_LABELS: Record<Category, string> = {
  speaking: 'expression orale',
  listening: 'compréhension orale',
  writing: 'expression écrite',
  grammar: 'grammaire et conjugaison',
};

// Une répartition valide contient des entiers de 0 à 100 dont la somme vaut 100 ; sinon on revient aux valeurs par défaut.
export function normalizeMix(raw: unknown): PracticeMix {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MIX };
  const mix = {} as PracticeMix;
  let sum = 0;
  for (const c of CATEGORIES) {
    const v = (raw as Record<string, unknown>)[c];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100) return { ...DEFAULT_MIX };
    mix[c] = v;
    sum += v;
  }
  return sum === 100 ? mix : { ...DEFAULT_MIX };
}

const KIND_CATEGORY: Record<string, Category> = {
  conversation: 'speaking',
  scenario: 'speaking',
  pronunciation: 'speaking',
  translation: 'speaking',
  assessment: 'speaking',
  final_assessment: 'speaking',
  daily_summary: 'speaking',
  flashcards: 'speaking',
  listening: 'listening',
  writing: 'writing',
  sentence: 'grammar',
  conjugation: 'grammar',
};

// Une révision compte dans la modalité réellement utilisée (enregistrée dans selection_reason.category).
export function categoryOf(kind: string, reviewCategory?: string | null): Category {
  if (kind === 'review') {
    return (CATEGORIES as readonly string[]).includes(reviewCategory || '') ? (reviewCategory as Category) : 'speaking';
  }
  return KIND_CATEGORY[kind] || 'speaking';
}

export type PracticeRow = { kind: string; category?: string | null; durationSec: number };

export type SelectorInput = {
  mix: PracticeMix;
  // Sessions des 7 derniers jours (durée effective).
  practice7d: PracticeRow[];
  // Types des dernières sessions, la plus récente en premier.
  lastKinds: string[];
  dueVocabCount: number;
  masteredDueCount: number;
  weakGrammarCount: number;
  openMistakes: Partial<Record<string, number>>;
  listeningGap: boolean;
  scenarioAvailable: boolean;
  isFinalDay: boolean;
  finalDone: boolean;
};

export type Phase = 'learn' | 'practice' | 'review';

export type Distribution = Record<Category, { sharePct: number; targetPct: number }>;

export type Suggestion = {
  kind: string;
  category: Category;
  phase: Phase;
  reviewFocus?: Category;
  reason: string;
  distribution: Distribution;
};

const PRIOR_SEC = 300;
// Ordre de départage stable (le premier gagne à score égal).
const TIE_ORDER = ['conversation', 'listening', 'scenario', 'sentence', 'conjugation', 'pronunciation', 'translation', 'writing', 'review'];
const cap = (v: number, max: number) => Math.min(Math.max(v, 0), max);

export function computeDistribution(mix: PracticeMix, rows: PracticeRow[]): Distribution {
  const sec = { speaking: 0, listening: 0, writing: 0, grammar: 0 } as Record<Category, number>;
  for (const r of rows) sec[categoryOf(r.kind, r.category)] += Math.max(0, r.durationSec || 0);
  const total = CATEGORIES.reduce((s, c) => s + sec[c], 0) + PRIOR_SEC;
  const out = {} as Distribution;
  for (const c of CATEGORIES) {
    // Un a priori léger (5 min réparties selon la cible) évite les décisions extrêmes sur un historique très court.
    out[c] = { sharePct: Math.round(((sec[c] + (PRIOR_SEC * mix[c]) / 100) / total) * 1000) / 10, targetPct: mix[c] };
  }
  return out;
}

const REVIEW_HINT: Record<Category, string> = {
  speaking: 'à l’oral, en réutilisant les expressions dans des phrases complètes',
  listening: 'en compréhension orale : écoute puis réponds',
  writing: 'à l’écrit',
  grammar: 'en grammaire et conjugaison',
};
export const reviewObjectiveHint = (c: Category) => `Révision ${REVIEW_HINT[c]}.`;

type Candidate = { kind: string; category: Category; score: number; why: string[] };

export function selectNextExercise(input: SelectorInput): Suggestion {
  const distribution = computeDistribution(input.mix, input.practice7d);
  const deficit = (c: Category) => distribution[c].targetPct - distribution[c].sharePct;
  const mk = (kind: string, category: Category, reason: string, phase: Phase, reviewFocus?: Category): Suggestion => ({
    kind,
    category,
    phase,
    reviewFocus,
    reason,
    distribution,
  });

  if (input.isFinalDay && !input.finalDone) {
    return mk('final_assessment', 'speaking', 'C’est le dernier jour du programme : place à l’évaluation finale pour mesurer ta progression.', 'practice');
  }

  const last = input.lastKinds[0];
  const lastThree = input.lastKinds.slice(0, 3);
  const noHistory = input.practice7d.length === 0 && input.lastKinds.length === 0;
  const m = input.openMistakes;
  const cands: Candidate[] = [];

  const base = (kind: string, category: Category, extra: number, why: string[]) => {
    let score = deficit(category) + extra;
    if (kind === last) score -= 20;
    else if (lastThree.includes(kind)) score -= 6;
    cands.push({ kind, category, score, why });
  };

  base('conversation', 'speaking', 2, []);
  if (input.scenarioAvailable) base('scenario', 'speaking', 4, ['une mise en situation est prévue aujourd’hui']);
  base('pronunciation', 'speaking', cap((m.pronunciation || 0) * 2, 8), (m.pronunciation || 0) > 0 ? ['des erreurs de prononciation restent à corriger'] : []);
  base('translation', 'speaking', cap(m.vocabulary || 0, 4), (m.vocabulary || 0) > 0 ? ['des erreurs de vocabulaire sont récentes'] : []);
  base('listening', 'listening', input.listeningGap ? 6 : 0, input.listeningGap ? ['ta compréhension est en retrait par rapport à ton expression'] : []);
  base('sentence', 'grammar', cap(input.weakGrammarCount * 3, 9) + cap((m.grammar || 0) * 2, 8), input.weakGrammarCount || m.grammar ? ['des points de grammaire sont encore fragiles'] : []);
  base('conjugation', 'grammar', cap(input.weakGrammarCount * 2, 6) + cap((m.conjugation || 0) * 2, 8), m.conjugation ? ['des erreurs de conjugaison reviennent'] : []);
  // L'écrit n'est proposé que s'il est en dessous de sa cible et pas deux fois de suite.
  if (deficit('writing') > 0 && last !== 'writing') base('writing', 'writing', 0, []);

  if (input.dueVocabCount >= 3 || input.masteredDueCount > 0) {
    const focus = (['speaking', 'listening', 'grammar'] as Category[]).reduce((best, c) => (deficit(c) > deficit(best) ? c : best), 'speaking' as Category);
    const why: string[] = [];
    if (input.dueVocabCount >= 3) why.push(`${input.dueVocabCount} expressions sont à revoir`);
    if (input.masteredDueCount > 0) why.push('des notions maîtrisées sont à revérifier pour vérifier qu’elles tiennent dans le temps');
    base('review', focus, (input.dueVocabCount >= 3 ? 8 + cap(input.dueVocabCount, 10) : 0) + (input.masteredDueCount > 0 ? 6 : 0), why);
  }

  cands.sort((a, b) => b.score - a.score || TIE_ORDER.indexOf(a.kind) - TIE_ORDER.indexOf(b.kind));
  const best = cands[0];

  const share = distribution[best.category];
  const parts: string[] = [];
  if (noHistory) parts.push('Je n’ai pas encore d’historique : on démarre par une conversation pour te connaître.');
  else {
    if (best.why.length) parts.push(`${best.why[0][0].toUpperCase()}${best.why[0].slice(1)}.`);
    if (deficit(best.category) > 2) {
      parts.push(`Ton ${CATEGORY_LABELS[best.category]} représente ${share.sharePct} % de ta pratique des 7 derniers jours pour un objectif de ${share.targetPct} %.`);
    } else if (!best.why.length) {
      parts.push('Ta répartition est équilibrée : on poursuit avec un exercice varié, différent du précédent.');
    }
  }
  if (last && last !== best.kind) parts.push('Il change du dernier exercice pour éviter la répétition.');

  const phase: Phase = best.kind === 'review' ? 'review' : ['listening', 'conversation', 'scenario'].includes(best.kind) ? 'practice' : 'learn';
  return mk(best.kind, best.category, parts.join(' '), phase, best.kind === 'review' ? best.category : undefined);
}
