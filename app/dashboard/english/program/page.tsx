'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi } from '@/components/english/client';
import ModeBadge from '@/components/english/ModeBadge';

type Adaptation = { trend: string; difficulty: string; priorities: string[]; light: boolean; newItems: number; oral: { speaking: boolean; listening: boolean }; proTopic?: string; reasons: string[] };
type Plan = { day_number: number; theme: string; objectives: string[]; adapted_notes?: string | null; focus?: { adaptation?: Adaptation } };
type Log = { date: string; day: number; trend: string; difficulty: string; priorities: string[]; reasons: string[]; daysChanged: number };
const TREND: Record<string, string> = { reinforce: 'Renforcement', steady: 'Rythme normal', accelerate: 'Accélération' };
const DIFF: Record<string, string> = { easier: 'plus accessible', standard: 'standard', harder: 'plus exigeante' };
type Data = {
  program: { id: string; days: number; kind: string; status: string } | null;
  currentDay?: number;
  plans: Plan[];
  doneByDay?: Record<number, number>;
  adaptations?: Log[];
};

export default function ProgramPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => eapi<Data>('program').then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  async function act(action: 'consolidation' | 'restart' | 'adapt') {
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
      <p className="text-xs text-white/40">Le programme s&apos;adapte chaque jour à vos quiz, conversations, erreurs et échéances. Les jours passés et vos acquis ne sont jamais modifiés.</p>
      {data.adaptations && data.adaptations.length > 0 && (() => {
        const last = data.adaptations[data.adaptations.length - 1];
        return (
          <div className="rounded-2xl border border-amber-300/30 bg-amber-500/10 p-3 text-sm">
            <div className="font-semibold">Dernière adaptation ({new Date(last.date).toLocaleDateString('fr-FR')}) : {TREND[last.trend] || last.trend}</div>
            <div className="text-xs text-white/70">Difficulté {DIFF[last.difficulty] || last.difficulty} · {last.daysChanged} jour(s) à venir ajusté(s)</div>
            {last.reasons.length > 0 && <div className="mt-1 text-xs text-white/70">Pourquoi : {last.reasons.join(' · ')}</div>}
            {last.priorities.length > 0 && <div className="mt-1 text-xs text-white/70">Priorités : {last.priorities.join(' · ')}</div>}
            {data.adaptations.length > 1 && (
              <details className="mt-2 text-xs text-white/60">
                <summary>Historique des adaptations</summary>
                <ul className="mt-1 space-y-1">{[...data.adaptations].reverse().slice(1).map((a) => <li key={a.date}>{new Date(a.date).toLocaleDateString('fr-FR')} (jour {a.day}) : {TREND[a.trend] || a.trend}, {a.priorities.slice(0, 2).join(' · ') || 'aucune priorité'}</li>)}</ul>
              </details>
            )}
          </div>
        );
      })()}
      <button disabled={busy} onClick={() => act('adapt')} className="w-full rounded-xl border border-white/15 py-2 text-sm">Recalculer l&apos;adaptation maintenant (gratuit)</button>
      {data.plans.map((p) => {
        const current = p.day_number === data.currentDay;
        const done = data.doneByDay?.[p.day_number] || 0;
        return (
          <div key={p.day_number} className={`rounded-2xl border p-3 ${current ? 'border-indigo-400/60 bg-indigo-600/15' : 'border-white/10 bg-white/5'}`}>
            <div className="flex justify-between text-xs text-white/50"><span>Jour {p.day_number}{current ? ' · aujourd\'hui' : ''}</span><span>{p.day_number < (data.currentDay || 1) ? `réalisé · ${done} session(s)` : `${done} session(s)`}</span></div>
            <div className="font-medium">{p.theme}</div>
            {p.objectives?.length > 0 && <ul className="list-disc pl-5 text-xs text-white/60">{p.objectives.map((o) => <li key={o}>{o}</li>)}</ul>}
            {p.adapted_notes && <div className="mt-1 text-xs text-amber-200">Adapté : {p.adapted_notes}</div>}
            {p.focus?.adaptation && p.day_number >= (data.currentDay || 1) && (
              <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                <span className="rounded-full bg-white/10 px-2 py-0.5">{TREND[p.focus.adaptation.trend] || p.focus.adaptation.trend}</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5">{DIFF[p.focus.adaptation.difficulty]}</span>
                {p.focus.adaptation.light && <span className="rounded-full bg-emerald-500/20 px-2 py-0.5">révision légère</span>}
                {p.focus.adaptation.oral.speaking && <span className="rounded-full bg-indigo-500/20 px-2 py-0.5">parole spontanée</span>}
                {p.focus.adaptation.oral.listening && <span className="rounded-full bg-indigo-500/20 px-2 py-0.5">compréhension orale</span>}
              </div>
            )}
          </div>
        );
      })}
      {finished && (
        <div className="space-y-2">
          <Link href="/dashboard/english/coach?kind=final_assessment&minutes=18" className="block rounded-xl bg-indigo-600 py-3 text-center font-semibold">Passer l&apos;évaluation finale (15-20 min)</Link>
          <div className="flex justify-center"><ModeBadge mode="natural" /></div>
          <button disabled={busy} onClick={() => act('consolidation')} className="w-full rounded-xl bg-white/10 py-3">Lancer la consolidation (30 jours)</button>
        </div>
      )}
      <button disabled={busy} onClick={() => act('restart')} className="w-full rounded-xl border border-white/10 py-2 text-xs text-white/50">Redémarrer un programme</button>
    </div>
  );
}
