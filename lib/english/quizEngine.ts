// Moteur de quiz : pur (aucun import, aucun accès base ni IA). Le code choisit les notions, fabrique les questions
// locales et corrige les réponses déterministes ; l'IA n'intervient que pour les notions sans gabarit local et
// pour les réponses ambiguës (voir quizData.ts).

export type QType = 'fr_en' | 'en_fr' | 'cloze' | 'mcq' | 'fix' | 'conjugation' | 'build' | 'listen' | 'oral' | 'pro';
export type QCategory = 'vocabulaire' | 'grammaire' | 'conjugaison' | 'erreurs' | 'pro' | 'oral' | 'comprehension';
export type Bucket = 'weak' | 'recent' | 'old' | 'mastered';
export type Mode = 'smart' | 'vocab' | 'grammar' | 'mistakes' | 'pro' | 'review' | 'oral';
export const MODES: Mode[] = ['smart', 'vocab', 'grammar', 'mistakes', 'pro', 'review', 'oral'];
export const MODE_LABELS: Record<Mode, string> = {
  smart: 'Quiz intelligent',
  vocab: 'Vocabulaire',
  grammar: 'Grammaire et conjugaison',
  mistakes: 'Mes erreurs',
  pro: 'Anglais professionnel',
  review: 'Révision générale',
  oral: 'Quiz oral',
};
export const QUIZ_SIZE = 20;
export const DEFAULT_SPLIT: Record<Bucket, number> = { weak: 8, recent: 6, old: 4, mastered: 2 };

export type Knowledge = {
  kind: 'vocab' | 'grammar' | 'mistake';
  key: string;
  label: string;
  translation?: string;
  example?: string;
  explanation?: string;
  category?: string;
  rule?: string;
  corrected?: string;
  natural?: string;
  topicKind?: 'grammar' | 'conjugation' | 'sentence';
  mastery: number;
  streak: number;
  timesSeen: number;
  timesCorrect: number;
  timesWrong: number;
  createdAt: string;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  recurring?: boolean;
};

export type Question = {
  index: number;
  type: QType;
  category: QCategory;
  bucket: Bucket;
  prompt: string;
  options?: string[];
  audioText?: string;
  expected: string[];
  explanation: string;
  example?: string;
  input: 'text' | 'choice' | 'voice';
  source: { kind: 'vocab' | 'grammar' | 'mistake' | 'pro'; key: string; topicKind?: 'grammar' | 'conjugation' | 'sentence' };
  ai?: boolean;
};

export type Verdict = 'correct' | 'typo' | 'acceptable' | 'wrong' | 'uncertain';
export type ErrorKind = 'vocabulaire' | 'grammaire' | 'faute_de_frappe' | 'formulation' | 'sens' | null;
export type Grade = { verdict: Verdict; correct: boolean; errorKind: ErrorKind; note?: string };
export type AnswerRecord = Grade & { answer: string; via: 'text' | 'voice' | 'choice' | 'skip'; at: string; feedback?: string };

// --- Outils de base ------------------------------------------------------------------------------------------------------------------
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const canon = (s: string) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/[^a-z0-9' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const loose = (s: string) => canon(s).replace(/^(to|a|an|the)\s+/, '');

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = i - 1;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
    }
  }
  return prev[b.length];
}

function overlap(expected: string, said: string) {
  const exp = canon(expected).split(' ').filter(Boolean);
  const got = new Set(canon(said).split(' '));
  return exp.length ? exp.filter((w) => got.has(w)).length / exp.length : 0;
}

// --- Mémoire : niveau de maîtrise -----------------------------------------------------------------------------------------------------
export type Tier = { key: 'discover' | 'learning' | 'consolidate' | 'almost' | 'mastered'; label: string; effective: number };
export function masteryTier(k: { mastery: number; streak: number; timesSeen: number; timesCorrect: number }): Tier {
  let e = Math.max(0, Math.min(100, k.mastery));
  // Plusieurs interrogations espacées sont nécessaires : une seule bonne réponse ne suffit jamais.
  if (k.timesSeen < 2) e = Math.min(e, 24);
  else if (k.timesCorrect < 3 || k.streak < 2) e = Math.min(e, 74);
  else if (k.streak < 3) e = Math.min(e, 89);
  if (e >= 90) return { key: 'mastered', label: 'Maîtrisé', effective: e };
  if (e >= 75) return { key: 'almost', label: 'Presque acquis', effective: e };
  if (e >= 50) return { key: 'consolidate', label: 'À consolider', effective: e };
  if (e >= 25) return { key: 'learning', label: "En cours d'apprentissage", effective: e };
  return { key: 'discover', label: 'À découvrir', effective: e };
}

// --- Sélection ----------------------------------------------------------------------------------------------------------------------
const DAY = 86_400_000;
export function bucketOf(k: Knowledge, nowMs: number): Bucket {
  if (k.kind === 'mistake' || k.recurring || k.timesWrong > k.timesCorrect || (k.timesWrong >= 1 && k.mastery < 60) || (k.kind === 'grammar' && k.mastery < 60 && k.timesSeen > 0)) return 'weak';
  const mastered = masteryTier(k).key === 'mastered' || (k.mastery >= 80 && k.streak >= 3);
  if (mastered) return 'mastered';
  if (nowMs - Date.parse(k.createdAt) <= 7 * DAY) return 'recent';
  return 'old';
}

export type QuizPick = { item: Knowledge; bucket: Bucket };
// Répartition par défaut 8/6/4/2, redistribuée selon les données réellement disponibles ; jamais de notion inventée.
export function composeQuiz(items: Knowledge[], opts: { size?: number; now?: number; rand: () => number; split?: Record<Bucket, number> }): { picks: QuizPick[]; shortfall: number } {
  const size = opts.size ?? QUIZ_SIZE;
  const now = opts.now ?? Date.now();
  const split = { ...DEFAULT_SPLIT, ...(opts.split || {}) };
  const buckets: Record<Bucket, Knowledge[]> = { weak: [], recent: [], old: [], mastered: [] };
  for (const k of items) buckets[bucketOf(k, now)].push(k);
  // Priorité aux notions échues, puis aux plus fragiles ; ordre aléatoire à égalité.
  const rank = (k: Knowledge) => (k.nextReviewAt && Date.parse(k.nextReviewAt) <= now ? 0 : 1) * 1000 + k.mastery + opts.rand() * 10;
  for (const b of Object.keys(buckets) as Bucket[]) buckets[b].sort((a, c) => rank(a) - rank(c));

  const taken: QuizPick[] = [];
  const used = new Set<string>();
  const take = (b: Bucket, n: number) => {
    for (const k of buckets[b]) {
      if (n <= 0) break;
      const id = `${k.kind}:${k.key}`;
      if (used.has(id)) continue;
      used.add(id);
      taken.push({ item: k, bucket: b });
      n -= 1;
    }
  };
  for (const b of ['weak', 'recent', 'old', 'mastered'] as Bucket[]) take(b, split[b]);
  // Redistribution : compléter avec ce qui reste, des plus prioritaires aux plus acquises.
  for (const b of ['weak', 'recent', 'old', 'mastered'] as Bucket[]) take(b, size - taken.length);

  // Réinterroger une même notion dans un autre contexte plutôt que d'en inventer : au plus 2 questions par notion.
  const picks = [...taken];
  for (const p of taken) {
    if (picks.length >= size) break;
    picks.push(p);
  }
  const final = shuffle(picks, opts.rand).slice(0, size);
  return { picks: final, shortfall: Math.max(0, size - final.length) };
}

// --- Fabrication locale des questions ---------------------------------------------------------------------------------------------
const split = (s: string) => [...new Set(String(s).split(/[;/,]| ou /i).map((x) => x.trim()).filter(Boolean))];

function localQuestion(p: QuizPick, used: Set<QType>, pool: Knowledge[], rand: () => number, oralOnly: boolean): Omit<Question, 'index'> | null {
  const k = p.item;
  const base = { bucket: p.bucket, source: { kind: k.kind, key: k.key, topicKind: k.topicKind } as Question['source'] };
  if (k.kind === 'vocab') {
    const hasTr = Boolean(k.translation);
    const blank = k.example && new RegExp(k.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(k.example);
    const others = pool.filter((o) => o.kind === 'vocab' && o.key !== k.key && o.translation && o.translation !== k.translation);
    const cands: QType[] = oralOnly ? ['oral', 'listen'] : ['fr_en', 'cloze', 'en_fr', 'listen', 'oral', 'mcq'];
    const ok = (t: QType) => !used.has(t) && (t === 'fr_en' || t === 'oral' ? hasTr : t === 'en_fr' ? hasTr : t === 'cloze' ? Boolean(blank) : t === 'mcq' ? hasTr && others.length >= 3 : true);
    // Variété : tirage parmi les questions de rappel disponibles ; le QCM (simple reconnaissance) n'arrive qu'en dernier recours.
    const available = cands.filter(ok);
    const recall = available.filter((t) => t !== 'mcq');
    const type = (recall.length ? recall : available)[Math.floor(rand() * (recall.length ? recall : available).length)] ?? cands.find((t) => t === 'listen' && !used.has(t));
    if (!type) return null;
    const explanation = `« ${k.label} » signifie « ${k.translation || '—'} ».`;
    const common = { ...base, explanation, example: k.example || undefined };
    switch (type) {
      case 'fr_en': return { ...common, type, category: 'vocabulaire', prompt: `Comment dit-on en anglais : « ${k.translation} » ?`, expected: [k.label, ...split(k.label)], input: 'text' };
      case 'en_fr': return { ...common, type, category: 'vocabulaire', prompt: `Que signifie « ${k.label} » ?`, expected: [k.translation!, ...split(k.translation!)], input: 'text' };
      case 'cloze': return { ...common, type, category: 'vocabulaire', prompt: `Complétez : ${k.example!.replace(new RegExp(k.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '_____')}`, expected: [k.label], input: 'text' };
      case 'mcq': {
        const wrong = shuffle(others, rand).slice(0, 3).map((o) => o.translation!);
        return { ...common, type, category: 'vocabulaire', prompt: `Quel est le sens de « ${k.label} » ?`, options: shuffle([k.translation!, ...wrong], rand), expected: [k.translation!], input: 'choice' };
      }
      case 'listen': return { ...common, type, category: 'comprehension', prompt: 'Écoutez puis écrivez ce que vous entendez.', audioText: k.label, expected: [k.label], input: 'text' };
      case 'oral': return { ...common, type, category: 'oral', prompt: `Dites à voix haute en anglais : « ${k.translation} »`, expected: [k.label, ...split(k.label)], input: 'voice' };
      default: return null;
    }
  }
  if (k.kind === 'mistake' && k.corrected) {
    const explanation = [k.explanation, k.rule ? `Règle : ${k.rule}.` : ''].filter(Boolean).join(' ') || `Formulation correcte : « ${k.corrected} ».`;
    const common = { ...base, explanation, example: k.natural || undefined, expected: [k.corrected, ...(k.natural ? [k.natural] : [])] };
    const cands: QType[] = oralOnly ? ['oral', 'listen'] : ['fix', 'oral', 'listen'];
    const type = cands.find((t) => !used.has(t));
    if (!type) return null;
    if (type === 'fix') return { ...common, type, category: 'erreurs', prompt: `Corrigez cette phrase : « ${k.label} »`, input: 'text' };
    if (type === 'oral') return { ...common, type, category: 'oral', prompt: `Dites à voix haute la version correcte de : « ${k.label} »`, input: 'voice' };
    return { ...common, type, category: 'comprehension', prompt: 'Écoutez la phrase corrigée puis écrivez-la.', audioText: k.corrected, input: 'text' };
  }
  return null;
}

export type GenNeed = QuizPick;
// Construit les questions locales ; les notions sans gabarit local (grammaire, conjugaison) sont renvoyées pour une génération groupée.
export function buildLocalQuestions(picks: QuizPick[], pool: Knowledge[], rand: () => number, opts: { oralOnly?: boolean } = {}) {
  const usedByItem = new Map<string, Set<QType>>();
  const questions: Omit<Question, 'index'>[] = [];
  const needs: GenNeed[] = [];
  for (const p of picks) {
    const id = `${p.item.kind}:${p.item.key}`;
    const used = usedByItem.get(id) || new Set<QType>();
    usedByItem.set(id, used);
    const q = localQuestion(p, used, pool, rand, Boolean(opts.oralOnly));
    if (q) {
      used.add(q.type);
      questions.push(q);
    } else if (p.item.kind === 'grammar') needs.push(p);
  }
  return { questions, needs };
}

export function finalizeQuestions(qs: Omit<Question, 'index'>[], rand: () => number): Question[] {
  // Mélange sans deux questions consécutives sur la même notion lorsque c'est possible.
  const pool = shuffle(qs, rand);
  const out: Omit<Question, 'index'>[] = [];
  while (pool.length) {
    const prev = out[out.length - 1];
    let i = prev ? pool.findIndex((q) => q.source.key !== prev.source.key) : 0;
    if (i < 0) i = 0;
    out.push(pool.splice(i, 1)[0]);
  }
  return out.map((q, index) => ({ ...q, index }));
}

// --- Correction déterministe ------------------------------------------------------------------------------------------------------
export function gradeAnswer(q: Pick<Question, 'type' | 'expected' | 'category'>, raw: string): Grade {
  const answer = String(raw ?? '').trim();
  if (!answer) return { verdict: 'wrong', correct: false, errorKind: q.category === 'vocabulaire' ? 'vocabulaire' : 'grammaire', note: 'Pas de réponse.' };
  const expected = q.expected.filter(Boolean);
  const a = loose(answer);

  if (expected.some((e) => loose(e) === a)) return { verdict: 'correct', correct: true, errorKind: null };

  if (q.type === 'oral') {
    if (expected.some((e) => overlap(e, answer) >= 0.75)) return { verdict: 'correct', correct: true, errorKind: null, note: 'Prononciation comprise.' };
    return { verdict: 'wrong', correct: false, errorKind: 'vocabulaire' };
  }
  const open = q.type === 'fix' || q.type === 'build' || q.type === 'conjugation' || q.type === 'pro';
  const best = Math.min(...expected.map((e) => levenshtein(a, loose(e))));
  const len = Math.max(...expected.map((e) => loose(e).length));
  // Phrases : une seule lettre d'écart sur un mot d'au moins 5 lettres (sinon « you » / « your » serait une faute de frappe).
  const wordTypo = (e: string) => {
    const x = a.split(' '), y = loose(e).split(' ');
    const diff = x.map((w, i) => [w, y[i]] as const).filter(([w, v]) => w !== v);
    return x.length === y.length && diff.length === 1 && diff[0][1] !== undefined && diff[0][1].length >= 5 && levenshtein(diff[0][0], diff[0][1]) <= 1;
  };
  const isTypo = open ? expected.some(wordTypo) : best <= (len <= 4 ? 0 : len <= 12 ? 1 : 2);
  if (isTypo) return { verdict: 'typo', correct: true, errorKind: 'faute_de_frappe', note: 'Petite faute de frappe, la réponse est acceptée.' };

  if (q.type === 'mcq' || q.type === 'listen' || q.type === 'cloze' || q.type === 'fr_en') {
    // Même mots, autre ordre : formulation plutôt que vocabulaire.
    const sameWords = expected.some((e) => canon(e).split(' ').sort().join(' ') === canon(answer).split(' ').sort().join(' '));
    return { verdict: 'wrong', correct: false, errorKind: sameWords ? 'formulation' : q.category === 'vocabulaire' || q.category === 'comprehension' ? 'vocabulaire' : 'grammaire' };
  }
  if (q.type === 'en_fr') {
    // Traduction libre : un sens proche mérite un examen (IA) plutôt qu'un refus automatique.
    return expected.some((e) => overlap(e, answer) >= 0.5 || best <= 3) ? { verdict: 'uncertain', correct: false, errorKind: 'sens' } : { verdict: 'wrong', correct: false, errorKind: 'sens' };
  }
  // Réponses ouvertes (correction, construction, conjugaison, mise en situation) : proche => à examiner.
  const close = expected.some((e) => overlap(e, answer) >= 0.6 || levenshtein(a, loose(e)) / Math.max(loose(e).length, 1) <= 0.3);
  return { verdict: close ? 'uncertain' : 'wrong', correct: false, errorKind: 'grammaire' };
}

// --- Résultats --------------------------------------------------------------------------------------------------------------------
export function scoreQuiz(questions: Pick<Question, 'index' | 'category' | 'source'>[], answers: Record<string, AnswerRecord | undefined>) {
  const total = questions.length;
  const correct = questions.filter((q) => answers[String(q.index)]?.correct).length;
  const byCategory: Record<string, { total: number; correct: number }> = {};
  for (const q of questions) {
    const c = (byCategory[q.category] ||= { total: 0, correct: 0 });
    c.total += 1;
    if (answers[String(q.index)]?.correct) c.correct += 1;
  }
  return {
    total,
    correct,
    wrong: total - correct,
    score20: total ? Math.round((correct / total) * 20 * 10) / 10 : 0,
    pct: total ? Math.round((correct / total) * 100) : 0,
    byCategory,
  };
}

// --- Sollicitations « quiz surprise » ---------------------------------------------------------------------------------------------
export type QuizPrefs = {
  enabled: boolean;
  minPerDay: number;
  maxPerDay: number;
  days: number[];
  start: string | null;
  end: string | null;
  minIntervalMin: number;
};
export const DEFAULT_QUIZ_PREFS: QuizPrefs = { enabled: true, minPerDay: 1, maxPerDay: 2, days: [1, 2, 3, 4, 5, 6, 7], start: null, end: null, minIntervalMin: 180 };

export function normalizeQuizPrefs(raw: unknown): QuizPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const time = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  const int = (v: unknown, d: number, min: number, max: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  const minPerDay = int(r.minPerDay, 1, 0, 6);
  const days = Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter((d) => d >= 1 && d <= 7))] : DEFAULT_QUIZ_PREFS.days;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    minPerDay,
    maxPerDay: Math.max(minPerDay, int(r.maxPerDay, 2, 0, 6)),
    days: days.length ? days : DEFAULT_QUIZ_PREFS.days,
    start: time(r.start),
    end: time(r.end),
    minIntervalMin: int(r.minIntervalMin, 180, 30, 720),
  };
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// Horaires du jour : nombre et minutes pseudo-aléatoires (imprévisibles pour l'utilisateur, stables pour le serveur), espacés d'au moins l'intervalle minimal.
export function planQuizSlots(prefs: QuizPrefs, userId: string, date: string, isoDow: number, window: { start: string; end: string }): number[] {
  if (!prefs.enabled || prefs.maxPerDay === 0 || !prefs.days.includes(isoDow)) return [];
  const start = toMin(prefs.start || window.start);
  const end = toMin(prefs.end || window.end);
  if (end <= start) return [];
  const rand = mulberry32(hashString(`${userId}|${date}|quiz`));
  const count = prefs.minPerDay + Math.floor(rand() * (prefs.maxPerDay - prefs.minPerDay + 1));
  const span = end - start;
  const slots: number[] = [];
  for (let i = 0; i < count; i++) {
    // Une plage par quiz pour garantir l'espacement, puis une minute aléatoire à l'intérieur.
    const seg = span / count;
    const lo = Math.round(start + seg * i + (i > 0 ? Math.min(prefs.minIntervalMin / 2, seg / 3) : 0));
    const hi = Math.round(start + seg * (i + 1) - 1);
    const minute = Math.round(lo + rand() * Math.max(0, hi - lo));
    if (slots.length && minute - slots[slots.length - 1] < prefs.minIntervalMin) continue;
    slots.push(minute);
  }
  return slots;
}

export type NoticeRow = { date: string; slot: number; status: 'sent' | 'snoozed' | 'skipped' | 'started'; sentAt?: string; snoozeUntil?: string };
// Un quiz est dû si un créneau du jour est passé (rattrapage 90 min) sans notification envoyée pour ce créneau.
export function dueQuizSlot(slots: number[], nowMinutes: number, notices: NoticeRow[], opts: { catchUpMin?: number } = {}): number | null {
  const catchUp = opts.catchUpMin ?? 90;
  const handled = new Set(notices.map((n) => n.slot));
  for (let i = 0; i < slots.length; i++) {
    if (handled.has(i)) continue;
    if (nowMinutes >= slots[i] && nowMinutes - slots[i] <= catchUp) return i;
  }
  return null;
}

export function quizNoticeCopy(ctx: { openMistakes: number; recentVocab: number; hasPro: boolean }, rand: () => number): string {
  const options = ['Quiz surprise : 20 questions pour tester tes acquis !'];
  if (ctx.recentVocab > 0) options.push("Te souviens-tu du vocabulaire appris récemment ?");
  if (ctx.openMistakes > 0) options.push('Il est temps de vérifier si tes dernières erreurs sont corrigées.');
  if (ctx.hasPro) options.push("Prêt pour un challenge d'anglais professionnel ?");
  return options[Math.floor(rand() * options.length)];
}
