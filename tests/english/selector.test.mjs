import test from 'node:test';
import assert from 'node:assert/strict';
import { selectNextExercise, normalizeMix, computeDistribution, categoryOf, DEFAULT_MIX } from '../../lib/english/selector.ts';
import { canProposePaidSession, isUuid } from '../../lib/english/budgetGate.ts';
import { nextSrs, SRS_INTERVALS_MIN } from '../../lib/english/srs.ts';
import { realtimeModelForKind } from '../../lib/english/config.ts';

const base = (over = {}) => ({
  mix: DEFAULT_MIX,
  practice7d: [],
  lastKinds: [],
  dueVocabCount: 0,
  masteredDueCount: 0,
  weakGrammarCount: 0,
  openMistakes: {},
  listeningGap: false,
  scenarioAvailable: false,
  isFinalDay: false,
  finalDone: false,
  ...over,
});
const row = (kind, durationSec, category) => ({ kind, durationSec, category });

test('normalizeMix : valeurs par défaut si invalide, accepte une répartition valide', () => {
  assert.deepEqual(normalizeMix(undefined), DEFAULT_MIX);
  assert.deepEqual(normalizeMix({ speaking: 60, listening: 30, writing: 10, grammar: 10 }), DEFAULT_MIX);
  assert.deepEqual(normalizeMix({ speaking: 50, listening: 30, writing: 10 }), DEFAULT_MIX);
  assert.deepEqual(normalizeMix({ speaking: 50.5, listening: 29.5, writing: 10, grammar: 10 }), DEFAULT_MIX);
  const custom = { speaking: 40, listening: 40, writing: 10, grammar: 10 };
  assert.deepEqual(normalizeMix(custom), custom);
});

test('la répartition est mesurée en durée et non en nombre de sessions', () => {
  const longListening = [row('listening', 1800), row('conversation', 120), row('conversation', 120)];
  const d = computeDistribution(DEFAULT_MIX, longListening);
  assert.ok(d.listening.sharePct > d.speaking.sharePct);
  const s = selectNextExercise(base({ practice7d: longListening, lastKinds: ['conversation', 'conversation', 'listening'] }));
  assert.equal(s.category, 'speaking');
});

test('une révision compte dans la modalité réellement utilisée', () => {
  assert.equal(categoryOf('review', 'listening'), 'listening');
  assert.equal(categoryOf('review'), 'speaking');
  assert.equal(categoryOf('conjugation'), 'grammar');
  const d = computeDistribution(DEFAULT_MIX, [row('review', 1200, 'listening')]);
  assert.ok(d.listening.sharePct > 60);
});

test('jamais deux fois le même exercice de suite', () => {
  for (const kind of ['conversation', 'listening', 'sentence', 'writing']) {
    const s = selectNextExercise(base({ practice7d: [row(kind, 300)], lastKinds: [kind] }));
    assert.notEqual(s.kind, kind);
  }
});

test('révision proposée quand au moins 3 expressions sont dues, avec modalité', () => {
  const s = selectNextExercise(base({ practice7d: [row('conversation', 300)], lastKinds: ['conversation'], dueVocabCount: 5 }));
  assert.equal(s.kind, 'review');
  assert.equal(s.phase, 'review');
  assert.ok(['speaking', 'listening', 'grammar'].includes(s.reviewFocus));
  assert.match(s.reason, /5 expressions/);
});

test('pas de révision sous le seuil, et les notions maîtrisées dues déclenchent une vérification', () => {
  const none = selectNextExercise(base({ practice7d: [row('conversation', 300)], lastKinds: ['conversation'], dueVocabCount: 2 }));
  assert.notEqual(none.kind, 'review');
  const verify = selectNextExercise(base({ practice7d: [row('conversation', 300)], lastKinds: ['conversation'], masteredDueCount: 1 }));
  assert.equal(verify.kind, 'review');
  assert.match(verify.reason, /maîtrisées/);
});

test('la modalité de révision suit le plus grand déficit', () => {
  const s = selectNextExercise(base({ practice7d: [row('conversation', 1800)], lastKinds: ['conversation'], dueVocabCount: 4 }));
  assert.equal(s.reviewFocus, 'listening');
});

test('nouvel utilisateur sans historique : conversation et explication', () => {
  const s = selectNextExercise(base());
  assert.equal(s.kind, 'conversation');
  assert.match(s.reason, /historique/);
});

test('dernier jour du programme : évaluation finale tant qu’elle n’est pas faite', () => {
  assert.equal(selectNextExercise(base({ isFinalDay: true })).kind, 'final_assessment');
  assert.notEqual(selectNextExercise(base({ isFinalDay: true, finalDone: true })).kind, 'final_assessment');
});

test('grammaire fragile et erreurs de conjugaison orientent le choix', () => {
  const s = selectNextExercise(
    base({ practice7d: [row('conversation', 300), row('listening', 180)], lastKinds: ['listening', 'conversation'], weakGrammarCount: 3, openMistakes: { conjugation: 4 } })
  );
  assert.equal(s.kind, 'conjugation');
});

test('écrit : seulement sous sa cible, jamais deux fois de suite', () => {
  const over = selectNextExercise(base({ practice7d: [row('writing', 900), row('conversation', 300)], lastKinds: ['conversation'] }));
  assert.notEqual(over.kind, 'writing');
  const justDone = selectNextExercise(base({ practice7d: [row('conversation', 900)], lastKinds: ['writing', 'conversation'] }));
  assert.notEqual(justDone.kind, 'writing');
});

test('écart de compréhension : l’écoute est favorisée à situation égale', () => {
  const input = base({ practice7d: [row('conversation', 420), row('listening', 250), row('sentence', 60), row('writing', 60)], lastKinds: ['conversation', 'sentence'] });
  const without = selectNextExercise(input);
  const gap = selectNextExercise({ ...input, listeningGap: true });
  assert.equal(gap.kind, 'listening');
  assert.notEqual(without.kind, gap.kind);
});

test('déterminisme : mêmes entrées, même résultat', () => {
  const input = base({ practice7d: [row('conversation', 300)], lastKinds: ['conversation'], dueVocabCount: 3 });
  assert.deepEqual(selectNextExercise(input), selectNextExercise(structuredClone(input)));
});

test('une répartition personnalisée est respectée', () => {
  const mix = { speaking: 10, listening: 10, writing: 10, grammar: 70 };
  const s = selectNextExercise(base({ mix, practice7d: [row('conversation', 600)], lastKinds: ['conversation'] }));
  assert.equal(s.category, 'grammar');
});

test('garde budgétaire : bloque seulement si le restant ne couvre pas la réservation', () => {
  assert.equal(canProposePaidSession(1, 0.5, 0.35), true);
  assert.equal(canProposePaidSession(1, 0.7, 0.35), false);
  assert.equal(canProposePaidSession(1, 0.65, 0.35), true);
  assert.equal(canProposePaidSession(1, 1.5, 0.35), false);
  assert.equal(canProposePaidSession(NaN, 0, 0.35), false);
});

test('cron ciblé : seul un uuid valide est accepté', () => {
  assert.equal(isUuid('3f2b8c1e-9d4a-4e6b-8a1c-0123456789ab'), true);
  assert.equal(isUuid("x' or '1'='1"), false);
  assert.equal(isUuid(''), false);
  assert.equal(isUuid(undefined), false);
});

test('tous les scénarios utilisent le modèle Mini', () => {
  for (const kind of ['scenario', 'conversation', 'final_assessment']) assert.match(realtimeModelForKind(kind), /mini/);
});

test('révisions espacées : 3, 7, 14 jours puis 30 et 60 jours', () => {
  const days = SRS_INTERVALS_MIN.map((m) => m / 1440);
  assert.deepEqual(days.slice(3), [3, 7, 14, 30, 60]);
  let s = { step: 0, streak: 0, mastery: 0, timesSeen: 0, timesCorrect: 0, timesWrong: 0 };
  for (let i = 0; i < 12; i += 1) s = nextSrs(s, true);
  assert.equal(s.step, SRS_INTERVALS_MIN.length - 1);
});

test('le cron n’importe aucune fonction OpenAI payante (seulement la lecture du budget)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['lib/english/notifier.ts', 'lib/english/selectorData.ts', 'lib/english/selector.ts']) {
    const src = readFileSync(file, 'utf8');
    const m = src.match(/import \{([^}]*)\} from '\.\/openai'/);
    const names = m ? m[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
    for (const n of names) assert.ok(['getBudgetUsd', 'getTodaySpendUsd'].includes(n), `${file} importe ${n}`);
    assert.ok(!/api\.openai\.com/.test(src));
  }
});
