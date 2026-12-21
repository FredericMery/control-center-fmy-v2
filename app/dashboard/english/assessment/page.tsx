'use client';

import { useEffect, useState } from 'react';
import CoachSession from '@/components/english/CoachSession';
import { eapi } from '@/components/english/client';
import type { AssessmentOption } from '@/lib/english/assessmentPlan';
import ModeBadge from '@/components/english/ModeBadge';

type Plan = {
  options: AssessmentOption[];
  recommended: number | null;
  reason: string;
  budget: { remainingDaily: number; dailyBudget: number; spentToday: number; reserved: number } | null;
};

const usd = (n: number) => `${n.toFixed(2)} $`;

export default function AssessmentPage() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);

  useEffect(() => {
    eapi<Plan>('assessment-plan', { method: 'GET' })
      .then(setPlan)
      .catch((e) => setError(e instanceof Error ? e.message : 'Budget indisponible'));
  }, []);

  if (minutes) {
    return <CoachSession kind="assessment" minutes={minutes} objective="Évaluation initiale du niveau d'anglais professionnel" autoRealtime />;
  }

  return (
    <div className="space-y-3">
      <ModeBadge mode="natural" />
      <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-white/70">
        Entretien oral naturel avec votre professeur : il parle en premier, vous répondez à voix haute (sans appuyer sur le micro à chaque fois). Le niveau obtenu est une estimation pédagogique, pas une certification. Vous pouvez aussi répondre par écrit.
      </div>
      {error && <div className="rounded-2xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
      {plan?.budget && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-white/80">
          Budget disponible aujourd&apos;hui : <b>{usd(plan.budget.remainingDaily)}</b> (dépensé {usd(plan.budget.spentToday)}, réservé {usd(plan.budget.reserved)} sur {usd(plan.budget.dailyBudget)}).
        </div>
      )}
      {plan?.options.map((o) => (
        <button
          key={o.minutes}
          disabled={!o.affordable}
          onClick={() => setMinutes(o.minutes)}
          className="w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-left text-sm disabled:opacity-40"
        >
          <div className="font-medium">{o.label}</div>
          <div className="text-white/60">Coût estimé ≈ {usd(o.expectedUsd)} · réservé au maximum {usd(o.reserveUsd)} (bilan final inclus){o.affordable ? '' : ' · budget insuffisant'}</div>
        </button>
      ))}
      {plan && <div className="text-xs text-white/60">{plan.reason} Aucun plafond n&apos;est modifié automatiquement ; l&apos;évaluation est sauvegardée au fil de l&apos;eau et peut être reprise.</div>}
      {!plan && !error && <div className="text-sm text-white/60">Calcul du budget…</div>}
    </div>
  );
}
