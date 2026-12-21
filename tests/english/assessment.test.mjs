import test from 'node:test';
import assert from 'node:assert/strict';
import { audioExtension, classifyCapture, describeSttError, pickRecorderMime } from '../../lib/english/audioFormat.ts';
import { planAssessment } from '../../lib/english/assessmentPlan.ts';

test('mime : MP4 privilégié sur Safari, extension réelle', () => {
  assert.equal(pickRecorderMime((m) => m === 'audio/mp4' || m === 'audio/webm'), 'audio/mp4');
  assert.equal(pickRecorderMime((m) => m.startsWith('audio/webm')), 'audio/webm;codecs=opus');
  assert.equal(pickRecorderMime(() => false), undefined);
  assert.equal(audioExtension('audio/mp4'), 'm4a');
  assert.equal(audioExtension('audio/webm;codecs=opus'), 'webm');
});

test('capture : panne technique distincte du silence', () => {
  assert.equal(classifyCapture({ bytes: 0, durationMs: 3000, peakLevel: 0.2 }), 'technical');
  assert.equal(classifyCapture({ bytes: 20000, durationMs: 3000, peakLevel: 0.001 }), 'silence');
  assert.equal(classifyCapture({ bytes: 20000, durationMs: 3000, peakLevel: 0.2 }), 'ok');
  assert.equal(classifyCapture({ bytes: 20000, durationMs: 3000, peakLevel: null }), 'ok');
});

test('erreur STT : budget et technique ne sont pas « rien entendu »', () => {
  assert.equal(describeSttError('Budget quotidien atteint', 402).kind, 'budget');
  const t = describeSttError('timeout', 500);
  assert.equal(t.kind, 'technical');
  assert.ok(!/rien entendu/i.test(t.text));
});

test('plan évaluation : durée proposée selon le budget, sans changer les plafonds', () => {
  const base = { ratePerMinute: 0.028, closeUsd: 0.03, remainingProgram: null };
  assert.equal(planAssessment({ ...base, remainingDaily: 2 }).recommended, 14);
  assert.equal(planAssessment({ ...base, remainingDaily: 0.3 }).recommended, 8);
  assert.equal(planAssessment({ ...base, remainingDaily: 0.05 }).recommended, null);
  assert.equal(planAssessment({ ...base, remainingDaily: 2, remainingProgram: 0.3 }).recommended, 8);
});

import { buildRealtimeInstructions } from '../../lib/english/prompts.ts';

test('consignes vocales : questions très courtes et boucle de correction, écoute inchangée', () => {
  const base = { context: 'ctx', targetMinutes: 5 };
  const conv = buildRealtimeInstructions({ ...base, kind: 'conversation' });
  assert.match(conv, /75%/);
  assert.match(conv, /Can you repeat/);
  assert.match(conv, /6 to 12 words/);
  const listening = buildRealtimeInstructions({ ...base, kind: 'listening' });
  assert.doesNotMatch(listening, /75%/);
  assert.match(listening, /ALWAYS finish your sentences/);
});
