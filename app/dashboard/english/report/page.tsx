'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi } from '@/components/english/client';
import ModeBadge from '@/components/english/ModeBadge';

type Report = {
  date: string;
  stats: {
    totalLearningMinutes: number;
    speakingMinutes: number;
    sessionsCompleted: number;
    newWords: string[];
    newWordsCount: number;
    masteredExpressions: number;
    recurringMistakes: string[];
    toReview: string[];
  };
  ai: { progressFr: string[]; toReviewFr: string[]; tomorrowObjectives: string[]; tomorrowFocus: string; summaryFr: string } | null;
};

export default function ReportPage() {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = (refresh = false) => {
    setLoading(true);
    eapi<Report>(`report${refresh ? '?refresh=1' : ''}`).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => load(), []);

  if (error) return <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>;
  if (!data) return <div className="animate-pulse text-white/50">Génération du bilan…</div>;
  const s = data.stats;

  return (
    <div className="space-y-3">
      <div className="text-sm text-white/50">Bilan du {data.date}</div>
      {data.ai?.summaryFr && <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-sm">{data.ai.summaryFr}</div>}
      <div className="grid grid-cols-2 gap-2 text-center text-sm">
        <Box label="Apprentissage" value={`${s.totalLearningMinutes} min`} />
        <Box label="Pratique orale" value={`${s.speakingMinutes} min`} />
        <Box label="Sessions" value={String(s.sessionsCompleted)} />
        <Box label="Expressions maîtrisées" value={String(s.masteredExpressions)} />
      </div>
      <List title={`Nouveaux mots (${s.newWordsCount})`} items={s.newWords} />
      <List title="Erreurs récurrentes" items={s.recurringMistakes} />
      <List title="Progrès constatés" items={data.ai?.progressFr || []} />
      <List title="Notions à revoir" items={[...(data.ai?.toReviewFr || []), ...s.toReview]} />
      <List title="Objectifs de demain" items={data.ai?.tomorrowObjectives || []} />
      <Link href="/dashboard/english/coach?kind=daily_summary&minutes=8" className="block rounded-2xl bg-indigo-600 py-3 text-center font-semibold">🎙️ Conversation de synthèse (5-10 min)</Link>
      <div className="flex justify-center"><ModeBadge mode="natural" /></div>
      <button onClick={() => load(true)} disabled={loading} className="w-full rounded-xl bg-white/10 py-2 text-sm">{loading ? 'Actualisation…' : 'Actualiser le bilan'}</button>
    </div>
  );
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="text-xl font-bold">{value}</div>
      <div className="text-xs text-white/50">{label}</div>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="mb-1 text-sm font-semibold">{title}</div>
      <ul className="list-disc space-y-0.5 pl-5 text-sm text-white/75">{items.map((i, n) => <li key={n}>{i}</li>)}</ul>
    </div>
  );
}
