// Deux modes d'interaction orale (aucun import : fonctions pures).
// natural : conversation Realtime mains libres. guided : exercice étape par étape avec actions manuelles.
export type InteractionMode = 'natural' | 'guided';

const NATURAL_KINDS = ['conversation', 'scenario', 'daily_summary', 'assessment', 'final_assessment'];

export const isNaturalKind = (kind?: string | null): boolean => NATURAL_KINDS.includes(kind || '');
export const modeForKind = (kind?: string | null): InteractionMode => (isNaturalKind(kind) ? 'natural' : 'guided');

export const MODE_INFO: Record<InteractionMode, { tag: string; sub: string; icon: string }> = {
  natural: { tag: 'Conversation naturelle', sub: 'Mains libres', icon: '🗣️' },
  guided: { tag: 'Exercice guidé', sub: 'Étape par étape', icon: '🎯' },
};

export type GuidedPhase = 'idle' | 'listening' | 'thinking' | 'speaking';

// Action attendue de l'utilisateur à chaque étape d'un exercice guidé.
export function guidedAction(phase: GuidedPhase, textOnly = false): string {
  if (textOnly) return phase === 'thinking' ? 'Analyse de ta réponse…' : 'Écris ta réponse, puis touche « Envoyer ».';
  switch (phase) {
    case 'listening':
      return 'Parle, puis touche 🎤 pour terminer l’enregistrement.';
    case 'thinking':
      return 'Analyse en cours… patiente un instant.';
    case 'speaking':
      return 'Écoute le coach.';
    default:
      return 'Touche 🎤 pour parler (ou écris ta réponse).';
  }
}

export type NaturalState = 'connecting' | 'coach_speaking' | 'waiting_user' | 'user_speaking' | 'analyzing' | 'closing' | 'error';

export function naturalStatus(state: NaturalState): { label: string; tone: 'coach' | 'you' | 'think' | 'wait' | 'off' } {
  switch (state) {
    case 'coach_speaking':
      return { label: 'Le coach parle', tone: 'coach' };
    case 'user_speaking':
      return { label: 'Le coach t’écoute', tone: 'you' };
    case 'analyzing':
      return { label: 'Le coach réfléchit', tone: 'think' };
    case 'waiting_user':
      return { label: 'À toi : parle naturellement', tone: 'you' };
    case 'error':
      return { label: 'Connexion interrompue', tone: 'off' };
    default:
      return { label: 'Connexion…', tone: 'wait' };
  }
}
