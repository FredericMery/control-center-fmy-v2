'use client';

import { useEffect, useState } from 'react';
import { eapi, formatDuration } from '@/components/english/client';
import { LevelBars } from '@/components/english/SessionReportView';
import { SESSION_KIND_LABELS } from '@/lib/english/config';

type Assessment = { kind: string; result: Record<string, number | string>; created_at: string };
type Data = {
  grammar: { topic: string; kind: string; mastery: number; attempts: number }[];
  assessments: Assessment[];
  totals: { sessions: number; totalSec: number; speakingSec: number; byKind: Record<string, number> };
};

export default function ProgressPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    eapi<Data>('progress').then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>;
  if (!data) return <div className="animate-pulse text-white/50">Chargement…</div>;

  const initial = data.assessments.find((a) => a.kind === 'assessment');
  const final = [...data.assessments].reverse().find((a) => a.kind === 'final_assessment');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Box label="Sessions" value={String(data.totals.sessions)} />
        <Box label="Temps total" value={formatDuration(data.totals.totalSec)} />
        <Box label="Oral" value={formatDuration(data.totals.speakingSec)} />
      </div>

      {initial && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
          <div className="text-sm font-semibold">Évaluation initiale : <span className="text-indigo-300">{String(initial.result.cefr)}</span></div>
          <LevelBars values={initial.result as Record<string, number>} />
        </div>
      )}
      {final && initial && (
        <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 space-y-2">
          <div className="text-sm font-semibold">Évaluation finale : {String(initial.result.cefr)} → {String(final.result.cefr)}</div>
          <LevelBars values={final.result as Record<string, number>} />
          <p className="text-xs text-white/50">Progrès observés sur vos évaluations, sans garantie de niveau.</p>
        </div>
      )}

      {data.grammar.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
          <div className="text-sm font-semibold">Grammaire et conjugaison</div>
          {data.grammar.map((g) => (
            <div key={g.topic}>
              <div className="flex justify-between text-xs text-white/60"><span>{g.topic}</span><span>{g.mastery}%</span></div>
              <div className="h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${g.mastery}%` }} /></div>
            </div>
          ))}
        </div>
      )}

      {Object.keys(data.totals.byKind).length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm space-y-1">
          <div className="font-semibold">Sessions par type</div>
          {Object.entries(data.totals.byKind).map(([k, n]) => (
            <div key={k} className="flex justify-between text-white/70"><span>{SESSION_KIND_LABELS[k as keyof typeof SESSION_KIND_LABELS] || k}</span><span>{n}</span></div>
          ))}
        </div>
      )}
      {data.totals.sessions === 0 && <div className="text-sm text-white/50">Aucune donnée pour l&apos;instant : vos statistiques proviennent uniquement de sessions réellement effectuées.</div>}
    </div>
  );
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-xs text-white/50">{label}</div>
    </div>
  );
}
