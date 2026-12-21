import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveDifficulties, mistakeIsResolved, buildTomorrowFocus, reviewMilestone } from '../../lib/english/pedagogy.ts';

test('difficulties need 2+ occurrences and are ranked', () => {
  const d = deriveDifficulties([
    { rule: 'Present perfect', occurrences: 3 },
    { rule: 'present  perfect', occurrences: 1 },
    { rule: 'Articles', occurrences: 2 },
    { rule: 'Prepositions', occurrences: 1 },
  ]);
  assert.deepEqual(d, ['Present perfect', 'Articles']);
});

test('mistake resolved only when grammar topic mastered', () => {
  assert.equal(mistakeIsResolved({ rule: 'Articles' }, [{ topic: 'articles', mastery: 85 }]), true);
  assert.equal(mistakeIsResolved({ rule: 'Articles' }, [{ topic: 'articles', mastery: 60 }]), false);
  assert.equal(mistakeIsResolved({ rule: '' }, [{ topic: 'x', mastery: 90 }]), false);
});

test('tomorrow focus is deterministic and empty when nothing to do', () => {
  assert.equal(buildTomorrowFocus({ difficulties: [], weakTopics: [], dueCount: 0, proTopics: [], daysLeft: 9 }), null);
  const f = buildTomorrowFocus({ difficulties: ['Articles'], weakTopics: [], dueCount: 8, proTopics: ['board meeting'], daysLeft: 1 });
  assert.match(f, /8 expressions/);
  assert.match(f, /Articles/);
  assert.match(f, /board meeting/);
});

test('review milestones are 3, 7, 14', () => {
  assert.equal(reviewMilestone(3), 3);
  assert.equal(reviewMilestone(7), 7);
  assert.equal(reviewMilestone(14), 14);
  assert.equal(reviewMilestone(5), null);
});

import { suggestVocab, classifyVocabUsage, helpCount } from '../../lib/english/vocabHelp.ts';
import { computePedagogy, wasRepeated } from '../../lib/english/pedagogyMetrics.ts';

test('aide vocabulaire : 3 à 6 mots pertinents, mots maîtrisés exclus, assistance réduite avec le niveau', () => {
  const items = suggestVocab({ question: 'How would you negotiate a new contract?', cefr: 'A2' });
  assert.ok(items.length >= 3 && items.length <= 6);
  assert.ok(items.some((i) => i.term === 'to negotiate'));
  assert.ok(items.every((i) => i.translation));
  const mastered = suggestVocab({ question: 'How would you negotiate a new contract?', cefr: 'A2', known: [{ term: 'agreement', mastery: 95 }] });
  assert.ok(!mastered.some((i) => i.term === 'agreement'));
  assert.ok(helpCount('C1') < helpCount('A2'));
  assert.ok(suggestVocab({ question: 'Hmm?', cefr: 'B1' }).length >= 3);
});

test('aide vocabulaire : mots en difficulté de l’apprenant réintégrés', () => {
  const items = suggestVocab({ question: 'Tell me about your customers.', cefr: 'B1', known: [{ term: 'to handle a complaint', translation: 'traiter une réclamation', mastery: 20, times_wrong: 2 }] });
  assert.equal(items[0].origin, 'consolidate');
});

test('usage du vocabulaire : proposé ≠ utilisé ≠ bien utilisé', () => {
  const proposed = [{ term: 'to negotiate', translation: 'négocier' }, { term: 'pricing', translation: 'tarification' }, { term: 'agreement', translation: 'accord' }];
  const usage = classifyVocabUsage(proposed, ['We negotiated the price', 'we reach an agreement yesterday'], [{ original: 'we reach an agreement yesterday', corrected: 'we reached an agreement yesterday' }]);
  const by = Object.fromEntries(usage.map((u) => [u.term, u]));
  assert.equal(by['to negotiate'].correct, true);
  assert.equal(by['pricing'].used, false);
  assert.equal(by['agreement'].difficulty, true);
});

test('métriques pédagogiques : pas de statistique inventée sur une session trop courte', () => {
  const short = computePedagogy({ transcript: [{ role: 'assistant', text: 'Hello?' }, { role: 'user', text: 'Hi' }], mistakes: [], usage: [], helpShown: true });
  assert.equal(short.reliable, false);
  assert.equal(short.learnerPct, null);
  const t = [
    { role: 'assistant', text: 'What does your company do?' }, { role: 'user', text: 'We are specialize in customer service for car dealers in France' },
    { role: 'assistant', text: 'We specialize in customer service. Can you repeat?' }, { role: 'user', text: 'We specialize in customer service' },
    { role: 'assistant', text: 'Good. Who are your customers?' }, { role: 'user', text: 'Our customers are dealerships and garages' },
  ];
  const m = computePedagogy({ transcript: t, mistakes: [{ corrected: 'We specialize in customer service' }], usage: [], helpShown: false });
  assert.equal(m.reliable, true);
  assert.ok(m.learnerPct > 50);
  assert.equal(m.correctionsRepeated, 1);
  assert.equal(wasRepeated('We specialize in customer service', ['no idea']), false);
});
