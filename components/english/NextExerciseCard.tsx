'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi } from './client';
import { SESSION_KIND_LABELS, type SessionKind } from '@/lib/english/config';
import { CATEGORIES, CATEGORY_LABELS, type Distribution, type Phase } from '@/lib/english/selector';
import ModeBadge from './ModeBadge';
import { modeForKind } from '@/lib/english/interactionMode';

type Next = { kind: string; category: string; phase: Phase; reviewFocus?: string; reason: string; scenarioId?: string; distribution: Distribution; source: string };

const PHASES: Record<Phase, string> = { learn: 'Apprentissage', practice: 'Pratique', review: 'Révision' };

// Recommandation du jour avec sa justification. En cas d'erreur, rien n'est affiché : le bouton standard reste disponible.
export default function NextExerciseCard() {
  const [next, setNext] = useState<Next | null>(null);
  const [why, setWhy] = useState(false);

  useEffect(() => {
    eapi<{ next: Next }>('next').then((r) => setNext(r.next)).catch(() => setNext(null));
  }, []);

  if (!next) return null;
  const params = new URLSearchParams({ kind: next.kind, suggested: '1' });
  if (next.scenarioId) params.set('scenario', next.scenarioId);
  if (next.reviewFocus) params.set('modality', next.reviewFocus);

  return (
    <div className="space-y-2 rounded-2xl border border-indigo-400/40 bg-indigo-600/15 p-4">
      <div className="text-xs uppercase text-indigo-300">Recommandé maintenant · {PHASES[next.phase]}</div>
      <ModeBadge mode={modeForKind(next.kind)} />
      <div className="text-lg font-semibold">
        {SESSION_KIND_LABELS[next.kind as SessionKind] || next.kind}
        {next.reviewFocus && <span className="text-sm font-normal text-white/60"> ({CATEGORY_LABELS[next.reviewFocus as keyof typeof CATEGORY_LABELS]})</span>}
      </div>
      <Link href={`/dashboard/english/coach?${params.toString()}`} className="block rounded-xl bg-indigo-600 py-2 text-center font-semibold">Commencer</Link>
      <button onClick={() => setWhy(!why)} className="text-xs text-white/60 underline">{why ? 'Masquer' : 'Pourquoi ?'}</button>
      {why && (
        <div className="space-y-1 text-xs text-white/70">
          <p>{next.reason}</p>
          <div>
            {CATEGORIES.map((c) => (
              <div key={c} className="flex justify-between">
                <span>{CATEGORY_LABELS[c]}</span>
                <span>{next.distribution[c].sharePct} % / cible {next.distribution[c].targetPct} %</span>
              </div>
            ))}
          </div>
          {next.source === 'fallback' && <p className="text-amber-300">Mode de secours : rotation standard.</p>}
        </div>
      )}
    </div>
  );
}
