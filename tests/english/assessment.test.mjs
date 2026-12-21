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

import { readFileSync } from 'node:fs';

// prompts.ts a des imports sans extension : on contrôle le texte source des consignes.
test('consignes vocales : questions très courtes et boucle de correction, écoute inchangée', () => {
  const src = readFileSync(new URL('../../lib/english/prompts.ts', import.meta.url), 'utf8');
  assert.match(src, /75% of the time/);
  assert.match(src, /Can you repeat\?/);
  assert.match(src, /6 to 12 words/);
  assert.match(src, /input\.kind === 'listening' \? \[\] : SPEAKING_TIME_RULES/);
});

import { modeForKind, guidedAction, naturalStatus } from '../../lib/english/interactionMode.ts';

test('modes d’interaction : vraies conversations = naturel, exercices = guidé', () => {
  for (const k of ['conversation', 'scenario', 'daily_summary', 'assessment', 'final_assessment']) assert.equal(modeForKind(k), 'natural', k);
  for (const k of ['listening', 'translation', 'conjugation', 'sentence', 'pronunciation', 'writing', 'flashcards', 'review']) assert.equal(modeForKind(k), 'guided', k);
  assert.match(guidedAction('idle'), /🎤/);
  assert.match(guidedAction('listening'), /terminer/);
  assert.match(guidedAction('idle', true), /Envoyer/);
  assert.equal(naturalStatus('coach_speaking').label, 'Le coach parle');
  assert.equal(naturalStatus('analyzing').label, 'Le coach réfléchit');
});
