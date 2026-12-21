// Machine à états de la conversation vocale temps réel.
// Fonction pure : aucun accès réseau, micro ou horloge (le temps est fourni par l'appelant), donc testable.
// La détection de parole et le déclenchement des réponses restent natifs (semantic_vad côté OpenAI) ;
// la machine ne fait que suivre l'état, et débloquer de façon déterministe les situations sans issue.

export type ConvState = 'connecting' | 'coach_speaking' | 'waiting_user' | 'user_speaking' | 'analyzing' | 'closing' | 'error';

export type ConvModel = {
  state: ConvState;
  since: number; // entrée dans l'état courant
  lastActivity: number; // dernier événement reçu du serveur
  responseActive: boolean;
  recoveries: number; // relances de réponse déjà tentées pour le tour en cours
  audioPlaying: boolean; // lecture audio du coach en cours (distincte de la fin de génération)
  truncated: boolean; // la dernière réponse a été coupée par une limite de génération
  truncRecoveries: number; // reprises de phrase coupée pour le tour en cours (max 1, jamais en boucle)
};

export type ConvEvent =
  | { type: 'connected'; now: number }
  | { type: 'response_created'; now: number }
  | { type: 'response_done'; now: number; status?: string; reason?: string }
  | { type: 'audio_started'; now: number }
  | { type: 'audio_stopped'; now: number }
  | { type: 'speech_started'; now: number }
  | { type: 'speech_stopped'; now: number }
  | { type: 'transcript'; now: number }
  | { type: 'connection_lost'; now: number; reason?: string }
  | { type: 'finish'; now: number }
  | { type: 'tick'; now: number };

export type ConvEffect =
  | { type: 'send_response_create' }
  | { type: 'commit_audio' }
  | { type: 'finish_truncated_reply' }
  | { type: 'notify'; message: string };

export const LIMITS = {
  connectingMs: 20_000,
  analyzingMs: 8_000,
  maxRecoveries: 2,
  coachSilentMs: 20_000,
  userSpeakingMs: 45_000,
} as const;

export function initialModel(now: number): ConvModel {
  return { state: 'connecting', since: now, lastActivity: now, responseActive: false, recoveries: 0, audioPlaying: false, truncated: false, truncRecoveries: 0 };
}

const enter = (m: ConvModel, state: ConvState, now: number): ConvModel => (m.state === state ? m : { ...m, state, since: now });

export function reduce(prev: ConvModel, ev: ConvEvent): { model: ConvModel; effects: ConvEffect[] } {
  const effects: ConvEffect[] = [];
  let m = ev.type === 'tick' ? prev : { ...prev, lastActivity: ev.now };

  // Après la clôture ou une erreur, seuls l'arrêt et la reprise sont gérés : aucune relance ni génération supplémentaire.
  if (m.state === 'closing') return { model: m, effects };
  if (ev.type === 'finish') return { model: enter(m, 'closing', ev.now), effects };
  if (ev.type === 'connection_lost') return { model: { ...enter(m, 'error', ev.now), responseActive: false }, effects };
  if (m.state === 'error') return { model: m, effects };

  switch (ev.type) {
    case 'connected':
      m = enter({ ...m, recoveries: 0 }, 'analyzing', ev.now);
      effects.push({ type: 'send_response_create' });
      break;
    case 'response_created':
      // Événement tardif pendant que l'utilisateur parle : on mémorise la réponse sans lui couper la parole.
      m = m.state === 'user_speaking' ? { ...m, responseActive: true } : enter({ ...m, responseActive: true }, 'coach_speaking', ev.now);
      break;
    case 'audio_started':
      m = { ...m, audioPlaying: true };
      if (m.state !== 'user_speaking') m = enter(m, 'coach_speaking', ev.now);
      break;
    case 'audio_stopped':
      m = { ...m, audioPlaying: false };
      // Phrase coupée involontairement : une seule reprise courte, une fois la lecture réellement terminée.
      if (m.truncated && !m.responseActive && m.truncRecoveries < 1 && m.state !== 'user_speaking') {
        m = enter({ ...m, truncated: false, truncRecoveries: m.truncRecoveries + 1 }, 'analyzing', ev.now);
        effects.push({ type: 'finish_truncated_reply' });
      } else if (!m.responseActive && m.state === 'coach_speaking') m = enter({ ...m, truncated: false }, 'waiting_user', ev.now);
      break;
    case 'response_done':
      m = { ...m, responseActive: false, truncated: ev.status === 'incomplete' && ev.reason === 'max_output_tokens' };
      // La parole n'est rendue qu'après la fin effective de la lecture audio (audio_stopped), pas à la fin de génération.
      // Réponse annulée par une interruption : l'utilisateur parle déjà, on ne revient pas en arrière.
      if ((m.state === 'coach_speaking' || m.state === 'analyzing') && !m.audioPlaying && !m.truncated) m = enter({ ...m, recoveries: 0 }, 'waiting_user', ev.now);
      else if (m.truncated && !m.audioPlaying && m.truncRecoveries < 1 && m.state !== 'user_speaking') {
        m = enter({ ...m, truncated: false, truncRecoveries: m.truncRecoveries + 1 }, 'analyzing', ev.now);
        effects.push({ type: 'finish_truncated_reply' });
      } else if (m.truncated && !m.audioPlaying) m = enter({ ...m, truncated: false }, 'waiting_user', ev.now);
      break;
    case 'speech_started':
      m = enter({ ...m, recoveries: 0, truncRecoveries: 0, truncated: false }, 'user_speaking', ev.now);
      break;
    case 'speech_stopped':
      m = enter(m, 'analyzing', ev.now);
      break;
    case 'transcript':
      break;
    case 'tick': {
      const waited = ev.now - m.since;
      if (m.state === 'connecting' && waited > LIMITS.connectingMs) {
        m = enter(m, 'error', ev.now);
        effects.push({ type: 'notify', message: 'La connexion vocale met trop de temps.' });
      } else if (m.state === 'analyzing' && waited > LIMITS.analyzingMs && !m.responseActive) {
        if (m.recoveries < LIMITS.maxRecoveries) {
          m = { ...m, recoveries: m.recoveries + 1, since: ev.now };
          effects.push({ type: 'send_response_create' });
        } else {
          m = enter({ ...m, recoveries: 0 }, 'waiting_user', ev.now);
          effects.push({ type: 'notify', message: "Le coach n'a pas répondu. Parlez à nouveau." });
        }
      } else if (m.state === 'coach_speaking' && ev.now - m.lastActivity > LIMITS.coachSilentMs) {
        m = enter({ ...m, responseActive: false, audioPlaying: false, truncated: false }, 'waiting_user', ev.now);
      } else if (m.state === 'user_speaking' && waited > LIMITS.userSpeakingMs) {
        // Bruit continu qui empêche de détecter la fin de parole : on clôt le tour manuellement.
        m = enter(m, 'analyzing', ev.now);
        effects.push({ type: 'commit_audio' });
      }
      // waiting_user : jamais d'action automatique. Un silence n'est pas une réponse.
      break;
    }
  }
  return { model: m, effects };
}

export const STATE_LABELS: Record<ConvState, string> = {
  connecting: 'Connexion…',
  coach_speaking: 'Le coach parle…',
  waiting_user: 'À vous de parler',
  user_speaking: 'Je vous écoute…',
  analyzing: 'Le coach analyse votre réponse…',
  closing: 'Fin de session…',
  error: 'Connexion interrompue',
};

// Journal de diagnostic : jamais de clé, de jeton, de SDP ni de contenu audio.
const SAFE_KEYS = ['type', 'event_id', 'response_id', 'item_id', 'status', 'code'];

export function sanitizeEvent(ev: unknown): string {
  if (!ev || typeof ev !== 'object') return '?';
  const o = ev as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of SAFE_KEYS) if (typeof o[k] === 'string' || typeof o[k] === 'number') parts.push(`${k}=${String(o[k]).slice(0, 40)}`);
  const response = o.response as Record<string, unknown> | undefined;
  if (response && typeof response.status === 'string') parts.push(`status=${response.status}`);
  const reason = (response?.status_details as Record<string, unknown> | undefined)?.reason;
  if (typeof reason === 'string') parts.push(`raison=${reason.slice(0, 60)}`);
  const usage = response?.usage as { output_tokens?: number } | undefined;
  if (typeof usage?.output_tokens === 'number') parts.push(`tokens_sortie=${usage.output_tokens}`);
  const detail = (o.error as Record<string, unknown> | undefined)?.message;
  if (typeof detail === 'string') parts.push(`error="${detail.slice(0, 120)}"`);
  if (typeof o.transcript === 'string') parts.push(`texte="${o.transcript.slice(0, 120)}"`);
  return parts.join(' ');
}

export type DiagEntry = { t: number; kind: 'state' | 'in' | 'out' | 'mic' | 'effect' | 'error'; text: string };

export function pushDiag(log: DiagEntry[], entry: DiagEntry, max = 500): DiagEntry[] {
  const next = log.length >= max ? log.slice(log.length - max + 1) : log.slice();
  next.push(entry);
  return next;
}

export function formatReport(log: DiagEntry[], meta: Record<string, string | number | boolean>): string {
  const head = Object.entries(meta).map(([k, v]) => `${k}: ${v}`);
  const lines = log.map((e) => `${(e.t / 1000).toFixed(2).padStart(7)}s [${e.kind}] ${e.text}`);
  return ['English Coach – rapport technique', ...head, '', ...lines].join('\n');
}
