'use client';

import CoachSession from '@/components/english/CoachSession';

export default function AssessmentPage() {
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-white/70">
        Évaluation initiale (10 à 15 min) : présentation, activité, compréhension, vocabulaire, conjugaison, phrases et mini-simulation. Répondez en anglais, même imparfaitement.
      </div>
      <CoachSession kind="assessment" minutes={14} objective="Évaluation initiale du niveau d'anglais professionnel" autoRealtime={false} />
    </div>
  );
}
