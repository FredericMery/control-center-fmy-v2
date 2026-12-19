'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi, formatDuration } from '@/components/english/client';

type Row = {
  id: string;
  kind: string;
  title: string;
  status: string;
  duration_sec: number;
  ended_at: string | null;
  created_at: string;
  report?: { summaryFr?: string; mistakes?: unknown[]; newExpressions?: unknown[] } | null;
};

// Historique des bilans pédagogiques : ouvrir un bilan ne relance ni conversation ni microphone.
export default function HistoryPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    eapi<{ sessions: Row[] }>('session?limit=60').then((r) => setRows(r.sessions)).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>;
  if (!rows) return <div className="text-white/50">Chargement…</div>;
  const done = rows.filter((r) => r.status === 'completed' && r.report);
  return (
    <div className="space-y-3">
      <div className="text-sm text-white/60">Retrouvez ici vos bilans passés : corrections, vocabulaire et axes de progression.</div>
      {done.length === 0 && <div className="text-sm text-white/50">Aucun bilan pour l&apos;instant.</div>}
      {done.map((r) => (
        <Link key={r.id} href={`/dashboard/english/session/${r.id}`} className="block rounded-2xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-center justify-between text-xs text-white/50">
            <span>{new Date(r.ended_at || r.created_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <span>{formatDuration(r.duration_sec)}</span>
          </div>
          <div className="text-sm font-semibold">{r.title}</div>
          {r.report?.summaryFr && <p className="mt-1 line-clamp-2 text-xs text-white/70">{r.report.summaryFr}</p>}
          <div className="mt-1 text-xs text-white/50">
            {r.report?.mistakes?.length || 0} corrections · {r.report?.newExpressions?.length || 0} expressions
          </div>
        </Link>
      ))}
      {rows.length > done.length && <div className="text-xs text-white/40">{rows.length - done.length} session(s) sans bilan (non terminées ou abandonnées) non listées.</div>}
    </div>
  );
}
