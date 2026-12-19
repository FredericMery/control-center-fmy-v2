'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi } from '@/components/english/client';

type Plan = { day_number: number; theme: string; objectives: string[]; adapted_notes?: string | null };
type Data = {
  program: { id: string; days: number; kind: string; status: string } | null;
  currentDay?: number;
  plans: Plan[];
  doneByDay?: Record<number, number>;
};

export default function ProgramPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => eapi<Data>('program').then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  async function act(action: 'consolidation' | 'restart') {
    if (action === 'restart' && !confirm('Redémarrer un nouveau programme ? L\'actuel sera conservé en historique.')) return;
    setBusy(true);
    try {
      await eapi('program', { body: { action } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>;
  if (!data) return <div className="animate-pulse text-white/50">Chargement…</div>;
  if (!data.program) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm space-y-2">
        <p>Votre programme sera généré après l&apos;évaluation initiale.</p>
        <Link href="/dashboard/english/assessment" className="inline-block rounded-xl bg-indigo-600 px-4 py-2">Démarrer l&apos;évaluation</Link>
      </div>
    );
  }
  const finished = (data.currentDay || 1) > data.program.days;

  return (
    <div className="space-y-3">
      <div className="text-sm text-white/60">
        {data.program.kind === 'consolidation' ? 'Programme de consolidation' : 'Programme intensif'} · {data.program.days} jours · jour actuel {Math.min(data.currentDay || 1, data.program.days)}
      </div>
      <p className="text-xs text-white/40">Trame initiale : le coach adapte le contenu selon vos progrès et difficultés.</p>
      {data.plans.map((p) => {
        const current = p.day_number === data.currentDay;
        const done = data.doneByDay?.[p.day_number] || 0;
        return (
          <div key={p.day_number} className={`rounded-2xl border p-3 ${current ? 'border-indigo-400/60 bg-indigo-600/15' : 'border-white/10 bg-white/5'}`}>
            <div className="flex justify-between text-xs text-white/50"><span>Jour {p.day_number}{current ? ' · aujourd\'hui' : ''}</span><span>{done} session(s)</span></div>
            <div className="font-medium">{p.theme}</div>
            {p.objectives?.length > 0 && <ul className="list-disc pl-5 text-xs text-white/60">{p.objectives.map((o) => <li key={o}>{o}</li>)}</ul>}
            {p.adapted_notes && <div className="mt-1 text-xs text-amber-200">Adapté : {p.adapted_notes}</div>}
          </div>
        );
      })}
      {finished && (
        <div className="space-y-2">
          <Link href="/dashboard/english/coach?kind=final_assessment&minutes=18" className="block rounded-xl bg-indigo-600 py-3 text-center font-semibold">Passer l&apos;évaluation finale (15-20 min)</Link>
          <button disabled={busy} onClick={() => act('consolidation')} className="w-full rounded-xl bg-white/10 py-3">Lancer la consolidation (30 jours)</button>
        </div>
      )}
      <button disabled={busy} onClick={() => act('restart')} className="w-full rounded-xl border border-white/10 py-2 text-xs text-white/50">Redémarrer un programme</button>
    </div>
  );
}
