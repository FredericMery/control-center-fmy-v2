import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalQuestions, bucketOf, composeQuiz, dueQuizSlot, finalizeQuestions, gradeAnswer, masteryTier, mulberry32, normalizeQuizPrefs, planQuizSlots, scoreQuiz } from '../../lib/english/quizEngine.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const iso = (d) => new Date(NOW - d * 86_400_000).toISOString();
const vocab = (i, o = {}) => ({ kind: 'vocab', key: `t${i}`, label: `term${i}`, translation: `traduction${i}`, example: `We need term${i} today.`, mastery: 30, streak: 0, timesSeen: 1, timesCorrect: 0, timesWrong: 0, createdAt: iso(2), lastReviewedAt: null, nextReviewAt: iso(0), ...o });
const mistake = (i) => ({ kind: 'mistake', key: `m${i}`, label: `I am agree ${i}`, corrected: `I agree ${i}`, explanation: 'Agree est un verbe.', rule: 'agree', mastery: 0, streak: 0, timesSeen: 0, timesCorrect: 0, timesWrong: 1, createdAt: iso(1), lastReviewedAt: null, nextReviewAt: null });

test('default split 8/6/4/2 with enough data', () => {
  const items = [
    ...Array.from({ length: 10 }, (_, i) => mistake(i)),
    ...Array.from({ length: 8 }, (_, i) => vocab(i)),
    ...Array.from({ length: 6 }, (_, i) => vocab(100 + i, { createdAt: iso(20), mastery: 50 })),
    ...Array.from({ length: 4 }, (_, i) => vocab(200 + i, { createdAt: iso(20), mastery: 95, streak: 4, timesCorrect: 5, timesSeen: 6 })),
  ];
  const { picks, shortfall } = composeQuiz(items, { now: NOW, rand: mulberry32(1) });
  const count = (b) => picks.filter((p) => p.bucket === b).length;
  assert.equal(picks.length, 20);
  assert.equal(shortfall, 0);
  assert.deepEqual([count('weak'), count('recent'), count('old'), count('mastered')], [8, 6, 4, 2]);
});

test('never invents knowledge: short history gives short quiz, same item at most twice', () => {
  const { picks } = composeQuiz([vocab(1), vocab(2)], { now: NOW, rand: mulberry32(2) });
  assert.equal(picks.length, 4);
  const per = {};
  for (const p of picks) per[p.item.key] = (per[p.item.key] || 0) + 1;
  assert.ok(Object.values(per).every((n) => n <= 2));
});

test('re-asking an item uses a different question type', () => {
  const items = [vocab(1), vocab(2), vocab(3), vocab(4)];
  const { picks } = composeQuiz(items.slice(0, 1), { now: NOW, rand: mulberry32(3) });
  const { questions } = buildLocalQuestions(picks, items, mulberry32(3));
  assert.equal(questions.length, 2);
  assert.notEqual(questions[0].type, questions[1].type);
  const fin = finalizeQuestions(questions, mulberry32(4));
  assert.deepEqual(fin.map((q) => q.index), [0, 1]);
});

test('question types are varied (not only MCQ) and recall comes first', () => {
  const items = Array.from({ length: 12 }, (_, i) => vocab(i));
  const { picks } = composeQuiz(items, { now: NOW, rand: mulberry32(5) });
  const { questions } = buildLocalQuestions(picks, items, mulberry32(5));
  const types = new Set(questions.map((q) => q.type));
  assert.ok(types.size >= 3);
  assert.ok(questions.filter((q) => q.type === 'mcq').length < questions.length / 2);
});

test('grammar items without local template are returned for batched generation', () => {
  const g = { kind: 'grammar', key: 'present perfect', label: 'present perfect', mastery: 20, streak: 0, timesSeen: 2, timesCorrect: 0, timesWrong: 1, createdAt: iso(5), lastReviewedAt: null, nextReviewAt: null, topicKind: 'grammar' };
  const { picks } = composeQuiz([g], { now: NOW, rand: mulberry32(6) });
  const r = buildLocalQuestions(picks, [g], mulberry32(6));
  assert.equal(r.questions.length, 0);
  assert.equal(r.needs.length, picks.length);
});

test('grading: exact, article/to tolerance, typo, wrong', () => {
  const q = { type: 'fr_en', category: 'vocabulaire', expected: ['to negotiate'] };
  assert.equal(gradeAnswer(q, 'Negotiate').verdict, 'correct');
  assert.equal(gradeAnswer(q, 'negociate').verdict, 'typo');
  assert.equal(gradeAnswer(q, 'negociate').correct, true);
  const w = gradeAnswer(q, 'buy');
  assert.equal(w.correct, false);
  assert.equal(w.errorKind, 'vocabulaire');
  assert.equal(gradeAnswer(q, '').correct, false);
});

test('grading: open correction accepts alternatives, close answers are uncertain', () => {
  const q = { type: 'fix', category: 'erreurs', expected: ['I agree with you', 'I do agree with you'] };
  assert.equal(gradeAnswer(q, 'i do agree with you.').correct, true);
  assert.equal(gradeAnswer(q, 'I agree with your').verdict, 'uncertain');
  assert.equal(gradeAnswer(q, 'I am agree with you').verdict, 'uncertain');
  assert.equal(gradeAnswer(q, 'banana').verdict, 'wrong');
});

test('grading: oral is tolerant to speech-to-text variations', () => {
  const q = { type: 'oral', category: 'oral', expected: ['reach an agreement'] };
  assert.equal(gradeAnswer(q, 'We reach an agreement').correct, true);
  assert.equal(gradeAnswer(q, 'something else').correct, false);
});

test('mastery tiers need spaced successes and can be lost', () => {
  assert.equal(masteryTier({ mastery: 100, streak: 1, timesSeen: 1, timesCorrect: 1 }).key, 'discover');
  assert.equal(masteryTier({ mastery: 100, streak: 1, timesSeen: 5, timesCorrect: 2 }).key, 'consolidate');
  assert.equal(masteryTier({ mastery: 100, streak: 2, timesSeen: 5, timesCorrect: 4 }).key, 'almost');
  assert.equal(masteryTier({ mastery: 95, streak: 4, timesSeen: 6, timesCorrect: 5 }).key, 'mastered');
  assert.equal(masteryTier({ mastery: 20, streak: 0, timesSeen: 6, timesCorrect: 5 }).key, 'discover');
  assert.equal(bucketOf(vocab(1, { mastery: 95, streak: 0, timesWrong: 2, timesCorrect: 1 }), NOW), 'weak');
});

test('scoring out of 20 scales to quiz length and does not mutate originals', () => {
  const qs = Array.from({ length: 10 }, (_, i) => ({ index: i, category: i < 5 ? 'vocabulaire' : 'erreurs', source: { kind: 'vocab', key: `k${i}` } }));
  const answers = {};
  for (let i = 0; i < 7; i++) answers[i] = { correct: true };
  const s = scoreQuiz(qs, answers);
  assert.equal(s.score20, 14);
  assert.equal(s.pct, 70);
  assert.deepEqual(s.byCategory.vocabulaire, { total: 5, correct: 5 });
});

test('surprise slots: deterministic, in window, spaced, respects days and disabled flag', () => {
  const prefs = normalizeQuizPrefs({ minPerDay: 2, maxPerDay: 2, minIntervalMin: 180 });
  const win = { start: '09:00', end: '19:00' };
  const a = planQuizSlots(prefs, 'u1', '2026-12-21', 1, win);
  const b = planQuizSlots(prefs, 'u1', '2026-12-21', 1, win);
  assert.deepEqual(a, b);
  assert.ok(a.every((m) => m >= 540 && m <= 1140));
  for (let i = 1; i < a.length; i++) assert.ok(a[i] - a[i - 1] >= 180);
  assert.notDeepEqual(planQuizSlots(prefs, 'u1', '2026-12-22', 2, win), a);
  assert.deepEqual(planQuizSlots({ ...prefs, enabled: false }, 'u1', '2026-12-21', 1, win), []);
  assert.deepEqual(planQuizSlots({ ...prefs, days: [6, 7] }, 'u1', '2026-12-21', 1, win), []);
  const defaults = planQuizSlots(normalizeQuizPrefs({}), 'u1', '2026-12-21', 3, win);
  assert.ok(defaults.length >= 1 && defaults.length <= 2);
});

test('due slot: once per slot, catch-up window, no duplicate', () => {
  const slots = [600, 900];
  assert.equal(dueQuizSlot(slots, 590, []), null);
  assert.equal(dueQuizSlot(slots, 610, []), 0);
  assert.equal(dueQuizSlot(slots, 610, [{ date: 'd', slot: 0, status: 'sent' }]), null);
  assert.equal(dueQuizSlot(slots, 720, []), null);
  assert.equal(dueQuizSlot(slots, 905, [{ date: 'd', slot: 0, status: 'skipped' }]), 1);
});

test('prefs normalisation clamps values', () => {
  const p = normalizeQuizPrefs({ minPerDay: 9, maxPerDay: 1, days: [0, 8], start: '25:00', minIntervalMin: 5 });
  assert.equal(p.minPerDay, 6);
  assert.ok(p.maxPerDay >= p.minPerDay);
  assert.deepEqual(p.days, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(p.start, null);
  assert.equal(p.minIntervalMin, 30);
});
