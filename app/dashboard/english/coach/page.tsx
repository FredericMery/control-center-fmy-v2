'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import CoachSession from '@/components/english/CoachSession';
import { SESSION_KINDS } from '@/lib/english/config';

function Inner() {
  const params = useSearchParams();
  const kindParam = params.get('kind') || 'conversation';
  const kind = (SESSION_KINDS as readonly string[]).includes(kindParam) ? kindParam : 'conversation';
  const scenarioId = params.get('scenario') || undefined;
  const minutes = Number(params.get('minutes')) || undefined;
  const topic = params.get('topic') || undefined;
  const fresh = params.get('new') === '1';
  const suggested = params.get('suggested') === '1';
  const modality = params.get('modality') || undefined;
  const key = `${kind}-${scenarioId}-${minutes}-${topic}-${fresh}-${suggested}-${modality}`;
  return <CoachSession key={key} kind={scenarioId ? 'scenario' : kind} scenarioId={scenarioId} minutes={minutes} topic={topic} fresh={fresh} suggested={suggested} modality={modality} />;
}

export default function CoachPage() {
  return (
    <Suspense fallback={<div className="animate-pulse text-white/50">Chargement…</div>}>
      <Inner />
    </Suspense>
  );
}
