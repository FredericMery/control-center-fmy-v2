import type { SessionKind } from './config';

export type CurriculumDay = {
  day: number;
  theme: string;
  focus: string;
  objectives: string[];
  grammar: string;
  verbs: string[];
  scenarioIds: string[];
};

// Trame initiale : l'IA l'adapte ensuite aux progrès et aux difficultés.
export const CURRICULUM: CurriculumDay[] = [
  { day: 1, theme: 'Évaluation initiale et présentation personnelle', focus: 'Se présenter, présent simple', objectives: ['Se présenter en 30 secondes', 'Utiliser le présent simple'], grammar: 'Present simple', verbs: ['be', 'have', 'do'], scenarioIds: ['informal'] },
  { day: 2, theme: "Présenter l'entreprise, ses activités et ses services", focus: 'Décrire son entreprise', objectives: ['Présenter son entreprise', 'Décrire ses services'], grammar: 'Present simple / there is', verbs: ['provide', 'develop', 'deliver'], scenarioIds: ['company-pitch'] },
  { day: 3, theme: 'Organisation, management, équipes et responsabilités', focus: 'Décrire son organisation', objectives: ['Décrire une équipe', 'Expliquer des responsabilités'], grammar: 'Présent continu vs simple', verbs: ['manage', 'take', 'give'], scenarioIds: ['team-management'] },
  { day: 4, theme: 'Relation client, satisfaction et traitement des demandes', focus: 'Traiter une demande client', objectives: ['Répondre à une demande', 'Rassurer un client'], grammar: 'Questions et politesse', verbs: ['get', 'need', 'resolve'], scenarioIds: ['complaint'] },
  { day: 5, theme: 'Intelligence artificielle, voicebots, automatisation et innovation', focus: 'Expliquer une solution IA', objectives: ['Expliquer un voicebot', 'Parler d’automatisation'], grammar: 'Présent / futur (will)', verbs: ['improve', 'increase', 'provide'], scenarioIds: ['ai-solution'] },
  { day: 6, theme: 'Développement commercial, démonstration et présentation d’une offre', focus: 'Présenter une offre', objectives: ['Mener une démo', 'Présenter une offre'], grammar: 'Conditionnel (would, could)', verbs: ['want', 'expect', 'agree'], scenarioIds: ['sales-demo'] },
  { day: 7, theme: 'Révision générale et première simulation de réunion', focus: 'Réviser et simuler une réunion', objectives: ['Réviser les jours 1 à 6', 'Première réunion simulée'], grammar: 'Révision', verbs: ['know', 'think', 'understand'], scenarioIds: ['renault-meeting'] },
  { day: 8, theme: 'Finance, chiffre d’affaires, coûts, marges et rentabilité', focus: 'Parler chiffres', objectives: ['Présenter un chiffre d’affaires', 'Comparer des périodes'], grammar: 'Passé simple et comparatifs', verbs: ['increase', 'decrease', 'achieve'], scenarioIds: ['financial-results', 'profitability-drop'] },
  { day: 9, theme: 'Négociation, contrats, tarifs et engagements', focus: 'Négocier', objectives: ['Négocier un tarif', 'S’engager avec nuance'], grammar: 'Conditionnels et formules polies', verbs: ['negotiate', 'agree', 'discuss'], scenarioIds: ['contract-negotiation', 'price-negotiation'] },
  { day: 10, theme: 'Production, performance, indicateurs et qualité de service', focus: 'Présenter des indicateurs', objectives: ['Présenter des KPI', 'Parler qualité de service'], grammar: 'Present perfect', verbs: ['achieve', 'deliver', 'improve'], scenarioIds: ['production-kpi'] },
  { day: 11, theme: 'Gestion de projet, délais, objectifs et plans d’action', focus: 'Piloter un projet', objectives: ['Expliquer un retard', 'Proposer un plan d’action'], grammar: 'Futur et prépositions de temps', verbs: ['expect', 'resolve', 'make'], scenarioIds: ['project-delay'] },
  { day: 12, theme: 'Appels d’offres, RFI, RFP et relations avec les constructeurs', focus: 'Répondre à un appel d’offres', objectives: ['Comprendre un RFP', 'Répondre à un acheteur'], grammar: 'Passif et formulations formelles', verbs: ['provide', 'deliver', 'develop'], scenarioIds: ['rfp-response', 'buyer-questions'] },
  { day: 13, theme: 'Management, résolution de problèmes et gestion des difficultés', focus: 'Résoudre un problème', objectives: ['Décrire un problème', 'Proposer des solutions'], grammar: 'Conditionnel et hypothèses', verbs: ['resolve', 'discuss', 'explain'], scenarioIds: ['team-management', 'complaint'] },
  { day: 14, theme: 'Réunion internationale, argumentation et gestion des objections', focus: 'Argumenter', objectives: ['Défendre une position', 'Répondre à une objection'], grammar: 'Connecteurs logiques', verbs: ['agree', 'explain', 'negotiate'], scenarioIds: ['international-meeting', 'objections'] },
  { day: 15, theme: 'Simulation professionnelle complète et évaluation finale', focus: 'Évaluation finale', objectives: ['Réunion de 15 à 20 minutes', 'Comparer niveau initial et final'], grammar: 'Synthèse', verbs: ['be', 'have', 'make'], scenarioIds: ['international-meeting'] },
];

export type Difficulty = 'easy' | 'medium' | 'hard';

export type Scenario = {
  id: string;
  title: string;
  context: string;
  objective: string;
  aiRole: string;
  difficulty: Difficulty;
  defaultMinutes: number;
};

export const AI_ROLES = [
  'Directeur général',
  'Directeur financier',
  'Acheteur',
  'Directeur commercial',
  'Responsable informatique',
  'Client mécontent',
  'Prospect',
  'Chef de projet',
  'Collaborateur',
] as const;

export const SCENARIOS: Scenario[] = [
  { id: 'company-pitch', title: 'Présenter son entreprise à un prospect', context: 'Premier rendez-vous avec un prospect qui ne connaît pas votre société.', objective: 'Présenter activité, clients et valeur ajoutée en anglais clair.', aiRole: 'Prospect', difficulty: 'easy', defaultMinutes: 8 },
  { id: 'ai-solution', title: "Présenter une solution d'intelligence artificielle", context: 'Vous présentez une solution IA / voicebot à un décideur.', objective: 'Expliquer le fonctionnement et les bénéfices sans jargon excessif.', aiRole: 'Directeur général', difficulty: 'medium', defaultMinutes: 10 },
  { id: 'sales-demo', title: 'Réaliser une démonstration commerciale', context: 'Démonstration en visioconférence devant un client potentiel.', objective: 'Dérouler une démo, répondre aux questions, conclure par une prochaine étape.', aiRole: 'Directeur commercial', difficulty: 'medium', defaultMinutes: 10 },
  { id: 'renault-meeting', title: 'Participer à une réunion avec Renault Group', context: 'Réunion de suivi avec un représentant du constructeur Renault Group.', objective: 'Faire le point sur un projet, répondre aux demandes, convenir des prochaines étapes.', aiRole: 'Chef de projet', difficulty: 'hard', defaultMinutes: 12 },
  { id: 'buyer-questions', title: "Répondre aux questions d'un acheteur", context: 'Un acheteur challenge votre offre (prix, délais, garanties).', objective: 'Répondre précisément et rester diplomate.', aiRole: 'Acheteur', difficulty: 'medium', defaultMinutes: 8 },
  { id: 'contract-negotiation', title: 'Négocier un contrat', context: 'Discussion des clauses principales d’un contrat de service.', objective: 'Défendre vos intérêts avec des formulations nuancées.', aiRole: 'Acheteur', difficulty: 'hard', defaultMinutes: 12 },
  { id: 'price-negotiation', title: 'Négocier un tarif', context: 'Le client demande une remise sur votre tarif.', objective: 'Négocier sans casser la relation, proposer des contreparties.', aiRole: 'Acheteur', difficulty: 'medium', defaultMinutes: 8 },
  { id: 'financial-results', title: 'Présenter des résultats financiers', context: 'Revue trimestrielle avec le directeur financier d’un partenaire.', objective: 'Présenter chiffre d’affaires, marges et perspectives.', aiRole: 'Directeur financier', difficulty: 'hard', defaultMinutes: 10 },
  { id: 'profitability-drop', title: 'Expliquer une baisse de rentabilité', context: 'Vous devez justifier une baisse de marge devant un associé.', objective: 'Expliquer les causes et proposer des actions correctives.', aiRole: 'Directeur financier', difficulty: 'hard', defaultMinutes: 10 },
  { id: 'production-kpi', title: 'Présenter des indicateurs de production', context: 'Point mensuel sur la performance et la qualité de service.', objective: 'Commenter des KPI et tendances.', aiRole: 'Directeur général', difficulty: 'medium', defaultMinutes: 10 },
  { id: 'rfp-response', title: "Répondre à un appel d'offres", context: 'Échange de clarification sur un RFP international.', objective: 'Clarifier le périmètre et présenter votre réponse.', aiRole: 'Acheteur', difficulty: 'hard', defaultMinutes: 12 },
  { id: 'international-meeting', title: 'Participer à une réunion internationale', context: 'Réunion multi-pays avec plusieurs interlocuteurs et accents.', objective: 'Intervenir, argumenter, reformuler, conclure.', aiRole: 'Directeur général', difficulty: 'hard', defaultMinutes: 15 },
  { id: 'complaint', title: 'Gérer une réclamation client', context: 'Un client mécontent signale un problème de service.', objective: 'Écouter, s’excuser avec justesse, proposer une solution.', aiRole: 'Client mécontent', difficulty: 'medium', defaultMinutes: 8 },
  { id: 'project-delay', title: 'Expliquer un retard de projet', context: 'Le projet a du retard ; le client attend des explications.', objective: 'Expliquer, rassurer et proposer un nouveau calendrier.', aiRole: 'Chef de projet', difficulty: 'medium', defaultMinutes: 8 },
  { id: 'strategy', title: "Présenter une stratégie d'entreprise", context: 'Présentation de la stratégie à un investisseur ou partenaire.', objective: 'Exposer vision, priorités et risques.', aiRole: 'Directeur général', difficulty: 'hard', defaultMinutes: 12 },
  { id: 'team-management', title: 'Manager une équipe', context: 'Point individuel avec un collaborateur en difficulté.', objective: 'Donner du feedback, fixer des objectifs.', aiRole: 'Collaborateur', difficulty: 'medium', defaultMinutes: 8 },
  { id: 'objections', title: 'Répondre à des objections commerciales', context: 'Le prospect multiplie les objections (prix, risque, concurrence).', objective: 'Traiter chaque objection avec calme.', aiRole: 'Prospect', difficulty: 'hard', defaultMinutes: 10 },
  { id: 'informal', title: 'Conversation informelle avant une réunion', context: 'Quelques minutes de small talk avant le début d’une réunion.', objective: 'Entretenir une conversation naturelle.', aiRole: 'Responsable informatique', difficulty: 'easy', defaultMinutes: 5 },
];

export function getScenario(id?: string | null): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export function getCurriculumDay(day: number): CurriculumDay {
  const clamped = Math.min(Math.max(day, 1), CURRICULUM.length);
  return CURRICULUM[clamped - 1];
}

// Répartition cible : 50 % oral, 30 % compréhension, 10 % écrit, 10 % grammaire.
const KIND_CYCLE: SessionKind[] = [
  'conversation', 'listening', 'translation', 'conversation', 'listening',
  'pronunciation', 'conversation', 'conjugation', 'scenario', 'listening',
  'conversation', 'writing', 'translation', 'sentence', 'conversation', 'listening',
];

export function pickSessionKind(index: number, opts: { dueReview: boolean; oralRatio?: number }): SessionKind {
  if (opts.dueReview && index % 4 === 3) return 'review';
  const kind = KIND_CYCLE[index % KIND_CYCLE.length];
  if ((opts.oralRatio ?? 50) < 30 && kind === 'conversation') return 'writing';
  return kind;
}
