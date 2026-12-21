import test from 'node:test';
import assert from 'node:assert/strict';
import { initialModel, reduce, LIMITS, sanitizeEvent, pushDiag, formatReport } from '../../lib/english/conversationMachine.ts';

// Rejoue des événements successifs ; renvoie le modèle final et tous les effets émis.
function run(events, start = 0) {
  let model = initialModel(start);
  const effects = [];
  for (const ev of events) {
    const r = reduce(model, ev);
    model = r.model;
    effects.push(...r.effects);
  }
  return { model, effects };
}
const at = (type, now, extra = {}) => ({ type, now, ...extra });

test('conversation normale : coach, utilisateur, analyse, coach', () => {
  const { model, effects } = run([
    at('connected', 100), at('response_created', 200), at('audio_started', 300), at('audio_stopped', 4000), at('response_done', 4100),
    at('speech_started', 6000), at('transcript', 8000), at('speech_stopped', 8000), at('response_created', 8500), at('audio_started', 8800),
  ]);
  assert.equal(model.state, 'coach_speaking');
  assert.deepEqual(effects, [{ type: 'send_response_create' }]); // seulement le message d'accueil : ensuite la réponse est native
});

test('un silence prolongé ne déclenche jamais de réponse', () => {
  const { model, effects } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('audio_stopped', 3000), at('response_done', 3100), at('tick', 120_000)]);
  assert.equal(model.state, 'waiting_user');
  assert.equal(effects.length, 1);
});

test('interruption : speech_started pendant le coach, puis response_done annulée tardive', () => {
  const { model } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('speech_started', 500), at('response_done', 520, { status: 'cancelled' }), at('audio_stopped', 530)]);
  assert.equal(model.state, 'user_speaking');
  assert.equal(model.responseActive, false);
});

test('événements dans le désordre : response_created tardif pendant que l’utilisateur parle', () => {
  const { model } = run([at('connected', 0), at('speech_started', 100), at('response_created', 150), at('audio_started', 160)]);
  assert.equal(model.state, 'user_speaking');
  assert.equal(model.responseActive, true);
});

test('pas de réponse après la fin de parole : 2 relances puis retour à l’écoute', () => {
  let { model, effects } = run([at('connected', 0), at('response_created', 10), at('response_done', 20), at('speech_started', 1000), at('speech_stopped', 2000)]);
  assert.equal(model.state, 'analyzing');
  let t = 2000;
  const sent = [];
  for (let i = 0; i < 3; i++) {
    t += LIMITS.analyzingMs + 1;
    const r = reduce(model, at('tick', t));
    model = r.model;
    sent.push(...r.effects);
  }
  assert.equal(sent.filter((e) => e.type === 'send_response_create').length, LIMITS.maxRecoveries);
  assert.equal(sent.at(-1).type, 'notify');
  assert.equal(model.state, 'waiting_user');
});

test('coach qui ne finit jamais de parler : retour à l’écoute', () => {
  const { model } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('tick', 20 + LIMITS.coachSilentMs + 1)]);
  assert.equal(model.state, 'waiting_user');
  assert.equal(model.responseActive, false);
});

test('bruit continu : le tour est clôturé manuellement', () => {
  const { model, effects } = run([at('connected', 0), at('response_done', 10), at('speech_started', 100), at('tick', 100 + LIMITS.userSpeakingMs + 1)]);
  assert.equal(model.state, 'analyzing');
  assert.ok(effects.some((e) => e.type === 'commit_audio'));
});

test('connexion trop longue ou perdue : état erreur, plus aucune génération', () => {
  let r = run([at('tick', LIMITS.connectingMs + 1)]);
  assert.equal(r.model.state, 'error');
  r = run([at('connected', 0), at('connection_lost', 50), at('speech_stopped', 60), at('tick', 99_999)]);
  assert.equal(r.model.state, 'error');
  assert.equal(r.effects.filter((e) => e.type === 'send_response_create').length, 1);
});

test('après la clôture : aucune relance ni changement d’état', () => {
  const { model, effects } = run([at('connected', 0), at('finish', 10), at('speech_stopped', 20), at('tick', 200_000), at('response_created', 210)]);
  assert.equal(model.state, 'closing');
  assert.equal(effects.filter((e) => e.type !== 'send_response_create').length, 0);
});

test('diagnostic : aucun secret, texte tronqué, journal borné', () => {
  const line = sanitizeEvent({ type: 'session.updated', client_secret: 'ek_SECRET', sdp: 'v=0 SECRET', api_key: 'sk-x', transcript: 'a'.repeat(500) });
  assert.ok(!/SECRET|sk-/.test(line));
  assert.ok(line.length < 200);
  let log = [];
  for (let i = 0; i < 700; i++) log = pushDiag(log, { t: i, kind: 'in', text: String(i) }, 500);
  assert.equal(log.length, 500);
  assert.match(formatReport(log, { a: 1 }), /rapport technique/);
});

test('phrase coupée (max_output_tokens) : une seule reprise après la fin de lecture, jamais de boucle', () => {
  let { model, effects } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('response_done', 3000, { status: 'incomplete', reason: 'max_output_tokens' })]);
  assert.equal(model.state, 'coach_speaking', 'la parole n’est pas rendue tant que la lecture continue');
  assert.ok(!effects.some((e) => e.type === 'finish_truncated_reply'));
  ({ model, effects } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('response_done', 3000, { status: 'incomplete', reason: 'max_output_tokens' }), at('audio_stopped', 3500)]));
  assert.equal(model.state, 'analyzing');
  // La reprise elle-même est coupée : aucune seconde reprise, la parole revient à l'utilisateur.
  const again = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('response_done', 3000, { status: 'incomplete', reason: 'max_output_tokens' }), at('audio_stopped', 3500), at('response_created', 3600), at('audio_started', 3700), at('response_done', 5000, { status: 'incomplete', reason: 'max_output_tokens' }), at('audio_stopped', 5200)]);
  assert.equal(again.model.state, 'waiting_user');
});

test('réponse complète : la parole revient après la fin réelle de lecture, pas à la fin de génération', () => {
  const mid = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('response_done', 1000, { status: 'completed' })]);
  assert.equal(mid.model.state, 'coach_speaking');
  const end = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('response_done', 1000, { status: 'completed' }), at('audio_stopped', 4000)]);
  assert.equal(end.model.state, 'waiting_user');
});

test('interruption volontaire : aucune reprise de phrase', () => {
  const { effects } = run([at('connected', 0), at('response_created', 10), at('audio_started', 20), at('speech_started', 500), at('response_done', 520, { status: 'cancelled' }), at('audio_stopped', 530)]);
  assert.ok(!effects.some((e) => e.type === 'finish_truncated_reply'));
});
