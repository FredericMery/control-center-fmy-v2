// Configuration centralisée du domaine English Coach.
// Les modèles sont surchargeables par variables d'environnement.

export const ENGLISH_MODELS = {
  chat: process.env.ENGLISH_MODEL_CHAT || 'gpt-4.1-mini',
  analysis: process.env.ENGLISH_MODEL_ANALYSIS || process.env.ENGLISH_MODEL_CHAT || 'gpt-4.1-mini',
  stt: process.env.ENGLISH_MODEL_STT || 'gpt-transcribe',
  tts: process.env.ENGLISH_MODEL_TTS || 'gpt-realtime-2.1-mini',
  realtime: process.env.ENGLISH_MODEL_REALTIME || 'gpt-realtime-2.1',
} as const;

export const ENGLISH_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'] as const;

// Coûts estimés en USD (surchargeables) ; servent au suivi et au budget quotidien.
export const ENGLISH_COSTS = {
  chatPer1kTokens: Number(process.env.ENGLISH_COST_CHAT_PER_1K || 0.001),
  sttPerMinute: Number(process.env.ENGLISH_COST_STT_PER_MIN || 0.003),
  ttsPer1kChars: Number(process.env.ENGLISH_COST_TTS_PER_1K_CHARS || 0.03),
  realtimePerMinute: Number(process.env.ENGLISH_COST_REALTIME_PER_MIN || 0.15),
};

export const ENGLISH_SERVICE_PREFIX = 'english:';

export const DEFAULT_DAILY_BUDGET_USD = Number(process.env.ENGLISH_DEFAULT_DAILY_BUDGET_USD || 2);

export const VOCAB_CATEGORIES = [
  'management',
  'finance',
  'commerce',
  'negociation',
  'automobile',
  'ia',
  'relation_client',
  'production',
  'informatique',
  'gestion_projet',
  'reunions',
  'expressions',
] as const;
export type VocabCategory = (typeof VOCAB_CATEGORIES)[number];

export const VOCAB_CATEGORY_LABELS: Record<VocabCategory, string> = {
  management: 'Management',
  finance: 'Finance',
  commerce: 'Commerce',
  negociation: 'Négociation',
  automobile: 'Automobile',
  ia: 'Intelligence artificielle',
  relation_client: 'Relation client',
  production: 'Production',
  informatique: 'Informatique',
  gestion_projet: 'Gestion de projet',
  reunions: 'Réunions',
  expressions: 'Expressions courantes',
};

export const SESSION_KINDS = [
  'conversation',
  'listening',
  'translation',
  'conjugation',
  'sentence',
  'pronunciation',
  'writing',
  'flashcards',
  'review',
  'scenario',
  'assessment',
  'final_assessment',
  'daily_summary',
] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  conversation: 'Conversation',
  listening: 'Compréhension orale',
  translation: 'Traduction orale',
  conjugation: 'Conjugaison',
  sentence: 'Construction de phrases',
  pronunciation: 'Prononciation',
  writing: 'Expression écrite',
  flashcards: 'Flashcards',
  review: 'Révision',
  scenario: 'Mise en situation',
  assessment: 'Évaluation initiale',
  final_assessment: 'Évaluation finale',
  daily_summary: 'Conversation de synthèse',
};

export const PRIORITY_VERBS = [
  'be', 'have', 'do', 'make', 'take', 'get', 'give', 'know', 'think', 'understand',
  'need', 'want', 'manage', 'improve', 'increase', 'decrease', 'develop', 'provide',
  'deliver', 'achieve', 'expect', 'agree', 'explain', 'discuss', 'negotiate', 'resolve',
] as const;

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
