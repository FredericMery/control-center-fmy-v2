import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptRemainingDays, analyse, buildNotes } from '../../lib/english/programAdapt.ts';

const sig = (o = {}) => ({
  quiz: { count: 2, avgPct: 70, byCategory: {} },
  sessions: { minutes: 60, speakingMinutes: 40, activeDays: 3, daysElapsed: 3, targetMinutesPerDay: 20 },
  vocab: { weak: [], weakCount: 0, dueCount: 2, masteredCount: 5, total: 30 },
  grammar: { weak: [], mastered: [] },
  difficulties: [], proTopics: [], ...o,
});
const days = [1, 2, 3, 4, 5].map((d) => ({ day: d, theme: `T${d}`, grammar: d === 2 ? 'Present perfect' : 'Autre' }));

test('weak quiz results reinforce, ease difficulty and stop new items', () => {
  const g = analyse(sig({ quiz: { count: 3, avgPct: 45, byCategory: {} }, grammar: { weak: ['articles'], mastered: [] } }));
  assert.equal(g.trend, 'reinforce');
  assert.equal(g.difficulty, 'easier');
  assert.equal(g.newItems, 0);
  assert.ok(g.priorities.includes('articles'));
});

test('strong results accelerate with harder exercises and more new items', () => {
  const g = analyse(sig({ quiz: { count: 3, avgPct: 92, byCategory: {} } }));
  assert.equal(g.trend, 'accelerate');
  assert.equal(g.difficulty, 'harder');
  assert.ok(g.newItems > 1);
});

test('no quiz data never invents a trend', () => {
  const g = analyse(sig({ quiz: { count: 0, avgPct: null, byCategory: {} } }));
  assert.equal(g.trend, 'steady');
  assert.deepEqual(g.priorities, []);
});

test('oral weaknesses are detected from quiz categories and speaking ratio', () => {
  const g = analyse(sig({ quiz: { count: 2, avgPct: 70, byCategory: { comprehension: { total: 5, correct: 2 }, oral: { total: 4, correct: 1 } } } }));
  assert.ok(g.listening && g.speaking);
  const low = analyse(sig({ sessions: { minutes: 30, speakingMinutes: 6, activeDays: 2, daysElapsed: 2, targetMinutesPerDay: 20 } }));
  assert.ok(low.speaking);
});

test('priorities rotate over remaining days and acquired notions get a light review', () => {
  const s = sig({ difficulties: ['articles', 'prépositions', 'present perfect'], grammar: { weak: [], mastered: ['present perfect'] } });
  const { days: out } = adaptRemainingDays(days, s);
  assert.equal(out.length, 5);
  assert.notDeepEqual(out[0].adaptation.priorities, out[1].adaptation.priorities);
  assert.ok(out.every((d) => d.adaptation.priorities.length >= 1));
  assert.equal(out[1].adaptation.light, true);
  assert.equal(out[0].adaptation.light, false);
});

test('adaptation is idempotent and does not accumulate', () => {
  const s = sig({ difficulties: ['articles', 'prépositions'], proTopics: ['Réunion budget'] });
  assert.deepEqual(adaptRemainingDays(days, s), adaptRemainingDays(days, s));
  assert.equal(adaptRemainingDays(days, s).days[0].adaptation.proTopic, 'Réunion budget');
});

test('notes stay short and explain why', () => {
  const s = sig({ quiz: { count: 3, avgPct: 40, byCategory: {} }, difficulties: ['articles'] });
  const n = buildNotes(adaptRemainingDays(days, s).days[0].adaptation);
  assert.ok(n.length <= 320);
  assert.match(n, /Pourquoi/);
});
