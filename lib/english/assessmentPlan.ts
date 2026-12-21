// Pur : options de durée de l'évaluation initiale selon le budget restant (aucun import, aucun plafond modifié).
export type AssessmentOption = {
  minutes: number;
  label: string;
  reserveUsd: number; // réservation maximale (durée + 1 min de marge + enveloppe de clôture pour le bilan)
  expectedUsd: number; // coût attendu (sans marge)
  affordable: boolean;
};

export function planAssessment(input: {
  ratePerMinute: number;
  closeUsd: number;
  remainingDaily: number;
  remainingProgram: number | null; // null : plafond global non appliqué
}): { options: AssessmentOption[]; recommended: number | null; reason: string } {
  const defs = [
    { minutes: 14, label: 'Complète (≈ 14 min)' },
    { minutes: 8, label: 'Courte (≈ 8 min)' },
  ];
  const limit = Math.min(input.remainingDaily, input.remainingProgram ?? Infinity);
  const options = defs.map((d) => {
    const reserveUsd = Number((input.ratePerMinute * (d.minutes + 1) + input.closeUsd).toFixed(4));
    const expectedUsd = Number((input.ratePerMinute * d.minutes + input.closeUsd).toFixed(4));
    return { ...d, reserveUsd, expectedUsd, affordable: Number.isFinite(limit) && limit >= reserveUsd };
  });
  const first = options.find((o) => o.affordable);
  return {
    options,
    recommended: first ? first.minutes : null,
    reason: first
      ? first.minutes === 14
        ? 'Le budget couvre l’évaluation complète.'
        : 'Budget limité : évaluation courte proposée. Vous pourrez la compléter plus tard.'
      : "Budget disponible insuffisant aujourd'hui : reprenez l'évaluation plus tard (aucun plafond n'est modifié automatiquement).",
  };
}
