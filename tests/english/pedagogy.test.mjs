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
