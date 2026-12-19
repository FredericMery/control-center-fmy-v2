// Garde budgétaire de proposition : pure, sans accès base ni IA.
// Proposer une session ne coûte rien ; on ne la propose que si le budget restant couvre sa réservation estimée
// (sans marge supplémentaire : le démarrage réel revérifie le budget côté serveur avec sa propre réservation).
export function canProposePaidSession(budgetUsd: number, spentUsd: number, reserveUsd: number): boolean {
  if (![budgetUsd, spentUsd, reserveUsd].every(Number.isFinite)) return false;
  return budgetUsd - spentUsd >= reserveUsd;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
