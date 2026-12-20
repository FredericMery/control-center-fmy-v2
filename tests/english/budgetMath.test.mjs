import test from 'node:test';
import assert from 'node:assert/strict';
import { realtimeBudget, nextRealtimeAttempt, planRealtimeSettlement, calibrateReserveRate, estimateChatUsd, estimateTtsUsd } from '../../lib/english/budgetMath.ts';

const SID = '11111111-1111-4111-8111-111111111111';
const MINI = 'gpt-realtime-2.1-mini';

test('réservation : 0,028 $/min × (durée + 1) et enveloppe de clôture distincte de 0,03 $', () => {
  assert.deepEqual(realtimeBudget(MINI, 5), { amountUsd: 0.168, closeUsd: 0.03 });
  assert.equal(realtimeBudget(MINI, 2).amountUsd, 0.084);
});

test('estimations des opérations courtes : plancher et bornes', () => {
  assert.ok(estimateChatUsd(100, 100, 0.001) >= 0.002);
  assert.ok(estimateTtsUsd(10_000, 0.03) <= 0.03 * 0.6 + 1e-9);
});

test('tentatives : première clé, enveloppe créée une seule fois', () => {
  const first = nextRealtimeAttempt(SID, []);
  assert.deepEqual(first, { ok: true, key: `rt:${SID}:1`, closeNeeded: true });
  const rows = [
    { operation_key: `rt:${SID}:1`, role: 'operation', status: 'active', phase: 'started' },
    { operation_key: `rt:${SID}:1:close`, role: 'close', status: 'active', phase: 'reserved' },
  ];
  const second = nextRealtimeAttempt(SID, rows);
  assert.deepEqual(second, { ok: true, key: `rt:${SID}:2`, closeNeeded: false });
});

test('tentative libérée par refus fournisseur : nouvelle clé, pas comptée comme connexion', () => {
  const rows = [
    { operation_key: `rt:${SID}:1`, role: 'operation', status: 'released', release_reason: 'provider_rejected' },
    { operation_key: `rt:${SID}:1:close`, role: 'close', status: 'released', release_reason: 'parent_released' },
  ];
  assert.deepEqual(nextRealtimeAttempt(SID, rows), { ok: true, key: `rt:${SID}:2`, closeNeeded: true });
});

test('au plus une reconnexion (2 connexions réellement délivrées) et 5 tentatives', () => {
  const live = (n) => ({ operation_key: `rt:${SID}:${n}`, role: 'operation', status: 'active', phase: 'started' });
  assert.deepEqual(nextRealtimeAttempt(SID, [live(1), live(2)]), { ok: false, reason: 'reconnect_limit' });
  const released = (n) => ({ operation_key: `rt:${SID}:${n}`, role: 'operation', status: 'released', release_reason: 'provider_rejected' });
  assert.deepEqual(nextRealtimeAttempt(SID, [1, 2, 3, 4, 5].map(released)), { ok: false, reason: 'too_many_attempts' });
});

test('règlement : le coût de la session est imputé une seule fois', () => {
  const rows = [
    { operation_key: 'a', role: 'operation', status: 'booked_unverified' },
    { operation_key: 'b', role: 'operation', status: 'active' },
    { operation_key: 'c', role: 'operation', status: 'settled' },
    { operation_key: 'a:close', role: 'close', status: 'active' },
  ];
  assert.deepEqual(planRealtimeSettlement(rows, 0.05), [{ key: 'a', usd: 0.05 }, { key: 'b', usd: 0 }]);
});

test('calibrage : rien sous 8 mesures, puis quantile 90 + 15 % borné', () => {
  assert.equal(calibrateReserveRate([0.017, 0.018]), null);
  const rate = calibrateReserveRate([0.015, 0.016, 0.017, 0.018, 0.018, 0.019, 0.02, 0.024]);
  assert.ok(rate > 0.02 && rate < 0.03, String(rate));
  assert.equal(calibrateReserveRate(Array(10).fill(0.5)), 0.07);
  assert.equal(calibrateReserveRate(Array(10).fill(0.001)), 0.02);
});
