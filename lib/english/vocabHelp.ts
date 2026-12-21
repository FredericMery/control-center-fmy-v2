// Aide vocabulaire contextuelle : sélection 100 % locale (aucun appel IA, aucune latence).
// Fonctions pures, sans import. Un mot affiché n'est jamais considéré comme acquis.
export type HelpItem = { term: string; translation: string; origin: 'new' | 'consolidate' };
export type KnownWord = { term: string; translation?: string; mastery?: number; times_wrong?: number; times_seen?: number };

type Topic = { keys: string[]; items: [string, string][] };

const TOPICS: Topic[] = [
  { keys: ['negotiat', 'contract', 'agreement', 'deal'], items: [['to negotiate', 'négocier'], ['agreement', 'accord'], ['pricing', 'tarification'], ['terms and conditions', 'conditions contractuelles'], ['to reach an agreement', 'parvenir à un accord'], ['to sign a contract', 'signer un contrat']] },
  { keys: ['company', 'business', 'do you do', 'work for', 'job', 'activity', 'introduce', 'yourself'], items: [['to specialize in', 'être spécialisé dans'], ['customers', 'clients'], ['to be in charge of', 'être responsable de'], ['department', 'service'], ['team', 'équipe'], ['to work for', 'travailler pour']] },
  { keys: ['meeting', 'agenda', 'schedule', 'appointment'], items: [['agenda', 'ordre du jour'], ['to schedule', 'planifier'], ['to attend', 'assister à'], ['minutes', 'compte rendu'], ['deadline', 'échéance'], ['to follow up', 'faire le suivi']] },
  { keys: ['customer', 'client', 'complain', 'problem', 'issue', 'support', 'service'], items: [['to handle a complaint', 'traiter une réclamation'], ['to apologize', 'présenter ses excuses'], ['solution', 'solution'], ['to solve', 'résoudre'], ['as soon as possible', 'dès que possible'], ['to follow up', 'faire le suivi']] },
  { keys: ['price', 'cost', 'budget', 'quote', 'invoice', 'payment', 'discount'], items: [['quote', 'devis'], ['invoice', 'facture'], ['discount', 'remise'], ['budget', 'budget'], ['payment terms', 'conditions de paiement'], ['to be over budget', 'dépasser le budget']] },
  { keys: ['sale', 'sell', 'offer', 'proposal', 'product', 'present'], items: [['to offer', 'proposer'], ['proposal', 'proposition'], ['benefit', 'avantage'], ['range', 'gamme'], ['to deliver', 'livrer'], ['to recommend', 'recommander']] },
  { keys: ['car', 'vehicle', 'dealership', 'garage', 'automotive'], items: [['vehicle', 'véhicule'], ['dealership', 'concession'], ['test drive', 'essai'], ['warranty', 'garantie'], ['delivery date', 'date de livraison'], ['trade-in', 'reprise']] },
  { keys: ['project', 'plan', 'goal', 'objective', 'target'], items: [['goal', 'objectif'], ['deadline', 'échéance'], ['to be on track', 'être dans les temps'], ['to postpone', 'reporter'], ['progress', 'avancement'], ['milestone', 'étape clé']] },
  { keys: ['ai', 'artificial', 'software', 'tool', 'automat', 'data'], items: [['artificial intelligence', 'intelligence artificielle'], ['to automate', 'automatiser'], ['tool', 'outil'], ['to save time', 'gagner du temps'], ['data', 'données'], ['to improve', 'améliorer']] },
  { keys: ['yesterday', 'last', 'ago', 'past', 'did you', 'happened'], items: [['last week', 'la semaine dernière'], ['I went', 'je suis allé'], ['I met', 'j’ai rencontré'], ['I had', 'j’ai eu'], ['it took', 'cela a pris'], ['I decided to', 'j’ai décidé de']] },
  { keys: ['tomorrow', 'next', 'future', 'will you', 'going to', 'plan to'], items: [['next week', 'la semaine prochaine'], ['I will', 'je vais'], ['I am going to', 'je vais (prévu)'], ['I plan to', 'je prévois de'], ['I hope to', 'j’espère'], ['as planned', 'comme prévu']] },
  { keys: ['explain', 'describe', 'how', 'why', 'reason'], items: [['because', 'parce que'], ['for example', 'par exemple'], ['first of all', 'tout d’abord'], ['in order to', 'afin de'], ['that is why', 'c’est pourquoi'], ['to explain', 'expliquer']] },
  { keys: ['opinion', 'think', 'agree', 'disagree', 'prefer'], items: [['in my opinion', 'à mon avis'], ['I agree', 'je suis d’accord'], ['I would rather', 'je préférerais'], ['on the other hand', 'd’un autre côté'], ['it depends on', 'cela dépend de'], ['to be convinced', 'être convaincu']] },
];

const GENERIC: [string, string][] = [
  ['I would like to', 'je voudrais'], ['to explain', 'expliquer'], ['customer', 'client'], ['to depend on', 'dépendre de'], ['as soon as possible', 'dès que possible'], ['to be able to', 'être capable de'],
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w);
const words = (s: string) => norm(s).split(' ').filter((w) => w.length > 2);
const core = (term: string) => norm(term).replace(/^to /, '');

// Nombre d'aides selon le niveau : l'assistance diminue quand le niveau progresse.
export function helpCount(cefr?: string | null): number {
  const c = (cefr || '').toUpperCase();
  if (c === 'A1' || c === 'A2') return 6;
  if (c === 'B1') return 5;
  if (c === 'B2') return 4;
  return 3;
}

export function suggestVocab(input: { question: string; cefr?: string | null; known?: KnownWord[]; max?: number }): HelpItem[] {
  const q = norm(input.question);
  const qWords = new Set(words(input.question).map(stem));
  const max = Math.min(Math.max(input.max ?? helpCount(input.cefr), 3), 6);
  const known = input.known || [];
  const knownKeys = new Set(known.map((k) => core(k.term)));
  const masteredKeys = new Set(known.filter((k) => (k.mastery ?? 0) >= 90).map((k) => core(k.term)));

  const scoredTopics = TOPICS.map((t) => ({ t, score: t.keys.filter((k) => q.includes(k)).length })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  const pool: [string, string][] = scoredTopics.flatMap((x) => x.t.items);
  if (!pool.length) pool.push(...GENERIC);

  // Mots du vocabulaire de l'apprenant : en difficulté / en cours, liés à la question ou à consolider.
  const learner = known
    .filter((k) => (k.mastery ?? 0) < 75)
    .map((k) => {
      const overlap = words(k.term).some((w) => qWords.has(stem(w))) ? 2 : 0;
      const weak = (k.times_wrong ?? 0) > 0 ? 1 : 0;
      return { k, score: overlap + weak };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.floor(max / 2)));

  const out: HelpItem[] = [];
  const seen = new Set<string>();
  const push = (term: string, translation: string, origin: HelpItem['origin']) => {
    const key = core(term);
    if (!key || seen.has(key) || masteredKeys.has(key) || out.length >= max) return;
    // L'aide ne doit pas être une phrase à lire : on écarte les éléments trop longs.
    if (term.split(/\s+/).length > 5) return;
    seen.add(key);
    out.push({ term, translation, origin });
  };
  for (const { k } of learner) push(k.term, k.translation || '', 'consolidate');
  for (const [term, fr] of pool) push(term, fr, knownKeys.has(core(term)) ? 'consolidate' : 'new');
  return out;
}

export type ProposedWord = { term: string; translation: string };
export type VocabUsage = { term: string; translation: string; used: boolean; correct: boolean; difficulty: boolean };

const tokens = (s: string) => core(s).split(' ').filter(Boolean);

function termUsed(term: string, text: string): boolean {
  const t = tokens(term);
  if (!t.length) return false;
  const hay = norm(text).split(' ').map(stem);
  const needle = t.map(stem);
  if (needle.length === 1) return hay.includes(needle[0]);
  // Expression : séquence de mots consécutifs (formes fléchies tolérées).
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return true;
  return false;
}

// Distingue mots proposés / utilisés / bien utilisés / utilisés avec difficulté, à partir des messages de l'apprenant.
export function classifyVocabUsage(proposed: ProposedWord[], learnerTexts: string[], mistakes: { original: string; corrected: string }[]): VocabUsage[] {
  return proposed.map((p) => {
    const used = learnerTexts.some((t) => termUsed(p.term, t));
    const difficulty = used && mistakes.some((m) => termUsed(p.term, m.original) || termUsed(p.term, m.corrected));
    return { term: p.term, translation: p.translation, used, difficulty, correct: used && !difficulty };
  });
}
