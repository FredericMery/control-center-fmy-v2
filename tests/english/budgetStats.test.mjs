import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBudgetReport, buildDayDetail, groupOf, parisDate, resolveRange, validateLimits } from '../../lib/english/budgetStats.ts';

const SID = '11111111-1111-4111-8111-111111111111';
const today = '2026-12-20';
const base = {
  today,
  range: { from: '2026-12-19', to: today },
  limits: { daily: 2, program: 45, target: 40, alertPct: 80, enforced: false },
  program: { start: '2026-12-19', days: 15 },
  reservedActive: 0.3,
  billed: [],
};
const row = (o) => ({ created_at: '2026-12-20T10:00:00Z', cost_estimate: 0, service: 'english:x', cost_kind: 'measured', ...o });

test('legacy reserve + settle net to actual; reservations and billed never added', () => {
  const rows = [
    row({ service: `english:rt-reserve:${SID}`, cost_estimate: 0.42, cost_kind: null }),
    row({ service: `english:rt-settle:${SID}`, cost_estimate: -0.4, cost_kind: null }),
    row({ service: 'english:realtime:k', cost_estimate: 5, cost_kind: 'billed' }),
  ];
  const r = buildBudgetReport({ ...base, rows, sessions: [] });
  assert.equal(r.totals.today, 0.02);
  assert.equal(r.reservedActive, 0.3);
});

test('weighted voice cost per minute from real durations', () => {
  const rows = [row({ service: 'english:realtime:k1', feature: 'realtime', session_id: SID, cost_estimate: 0.17 })];
  const sessions = [{ id: SID, kind: 'conversation', status: 'completed', duration_sec: 600, speaking_sec: 200, created_at: '2026-12-20T09:00:00Z' }];
  const r = buildBudgetReport({ ...base, rows, sessions });
  assert.equal(r.unit.voiceMinute, 0.017);
  assert.equal(r.unit.conversation, 0.17);
  assert.equal(r.history.at(-1).voiceSec, 600);
});

test('late negative correction keeps totals right; suspect cost flagged', () => {
  const rows = [
    row({ service: `english:sweep:k`, feature: 'realtime', session_id: SID, cost_estimate: 0.1, cost_kind: 'estimated' }),
    row({ service: `english:sweep-reversal:k`, feature: 'realtime', session_id: SID, cost_estimate: -0.1, cost_kind: 'estimated' }),
    row({ service: `english:realtime:k`, feature: 'realtime', session_id: SID, cost_estimate: 0.0005 }),
  ];
  const sessions = [{ id: SID, kind: 'conversation', status: 'completed', duration_sec: 133, speaking_sec: 0, created_at: '2026-12-20T09:00:00Z' }];
  const r = buildBudgetReport({ ...base, rows, sessions });
  assert.equal(r.totals.today, 0.0005);
  assert.equal(r.quality.suspectSessions.length, 1);
});

test('grouping, Paris day, ranges', () => {
  assert.equal(groupOf(row({ service: 'english:quiz-gen:abc' })), 'quiz');
  assert.equal(groupOf(row({ service: 'english:report:abc' })), 'bilan');
  assert.equal(parisDate('2026-12-19T23:30:00Z'), '2026-12-20');
  assert.deepEqual(resolveRange('7d', today, null), { from: '2026-12-14', to: today });
  assert.deepEqual(resolveRange('custom', today, null, { from: '2026-12-10', to: '2026-12-01' }), { from: '2026-12-01', to: '2026-12-10' });
});

test('projection and day detail', () => {
  const rows = [row({ service: 'english:realtime:k', feature: 'realtime', session_id: SID, cost_estimate: 3 }), row({ service: 'english:stt', feature: 'stt', cost_estimate: 0.01 })];
  const sessions = [{ id: SID, kind: 'conversation', status: 'completed', duration_sec: 300, speaking_sec: 0, created_at: '2026-12-20T09:00:00Z' }];
  const r = buildBudgetReport({ ...base, rows, sessions });
  assert.equal(r.projection.elapsedDays, 2);
  assert.equal(r.projection.projectedUsd, 22.57);
  assert.equal(r.projection.daysLeft, 13);
  const d = buildDayDetail(today, rows, sessions);
  assert.equal(d.length, 2);
  assert.equal(d[0].total, 3);
});

test('limits validation is explicit and strict', () => {
  assert.equal(validateLimits({ daily_budget_usd: 'abc' }).ok, false);
  assert.equal(validateLimits({}).ok, false);
  assert.equal(validateLimits({ program_budget_enforced: 'yes' }).ok, false);
  assert.equal(validateLimits({ program_budget_usd: 40, program_budget_target_usd: 45 }).ok, false);
  const ok = validateLimits({ daily_budget_usd: 2, program_budget_enforced: true });
  assert.equal(ok.ok, true);
});
