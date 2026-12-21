'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AI_ROLES, SCENARIOS, type Difficulty } from '@/lib/english/curriculum';
import ModeBadge from '@/components/english/ModeBadge';

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'Facile', medium: 'Moyen', hard: 'Avancé' };
const DIFF_STYLE: Record<Difficulty, string> = {
  easy: 'bg-emerald-500/20 text-emerald-200',
  medium: 'bg-amber-500/20 text-amber-200',
  hard: 'bg-rose-500/20 text-rose-200',
};

export default function ScenariosPage() {
  const [minutes, setMinutes] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<'all' | Difficulty>('all');

  return (
    <div className="space-y-3">
      <p className="text-sm text-white/60">Lancez librement une simulation avec un interlocuteur IA ({AI_ROLES.length} rôles possibles). Les questions s&apos;adaptent à vos réponses ; un bilan est généré à la fin.</p>
      <div className="flex gap-2 text-xs">
        {(['all', 'easy', 'medium', 'hard'] as const).map((d) => (
          <button key={d} onClick={() => setFilter(d)} className={`rounded-full border px-3 py-1 ${filter === d ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5'}`}>
            {d === 'all' ? 'Tous' : DIFF_LABEL[d]}
          </button>
        ))}
      </div>
      {SCENARIOS.filter((s) => filter === 'all' || s.difficulty === filter).map((s) => {
        const m = minutes[s.id] || s.defaultMinutes;
        return (
          <div key={s.id} className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold">{s.title}</div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${DIFF_STYLE[s.difficulty]}`}>{DIFF_LABEL[s.difficulty]}</span>
            </div>
            <p className="text-sm text-white/70">{s.context}</p>
            <p className="text-xs text-white/50">Objectif : {s.objective}</p>
            <p className="text-xs text-white/50">Interlocuteur IA : {s.aiRole}</p>
            <ModeBadge mode="natural" />
            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="text-xs text-white/60">
                Durée
                <select value={m} onChange={(e) => setMinutes((prev) => ({ ...prev, [s.id]: Number(e.target.value) }))} className="ml-2 rounded-lg bg-white/10 px-2 py-1">
                  {[5, 8, 10, 12, 15, 20].map((v) => <option key={v} value={v}>{v} min</option>)}
                </select>
              </label>
              <Link href={`/dashboard/english/coach?scenario=${s.id}&minutes=${m}`} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium">Lancer</Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}
