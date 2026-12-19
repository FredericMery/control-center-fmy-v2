'use client';

import { useCallback, useEffect, useState } from 'react';
import { eapi, useSpeech } from '@/components/english/client';
import ListenButton from '@/components/english/ListenButton';

type Mistake = {
  id: string;
  category: string;
  severity: 'blocking' | 'minor';
  original: string;
  corrected: string;
  natural_version: string | null;
  explanation_fr: string;
  occurrences: number;
};

export default function MistakesPage() {
  const [items, setItems] = useState<Mistake[]>([]);
  const [resolved, setResolved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { speak } = useSpeech(1);

  const load = useCallback(async () => {
    try {
      setItems((await eapi<{ items: Mistake[] }>(`mistakes?resolved=${resolved ? 1 : 0}`)).items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  }, [resolved]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex gap-2 text-xs">
        <button onClick={() => setResolved(false)} className={`rounded-full border px-3 py-1 ${!resolved ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5'}`}>À travailler</button>
        <button onClick={() => setResolved(true)} className={`rounded-full border px-3 py-1 ${resolved ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5'}`}>Résolues</button>
      </div>
      {error && <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>}
      {items.length === 0 && !error && <div className="text-sm text-white/50">Aucune erreur enregistrée ici.</div>}
      {items.map((m) => (
        <div key={m.id} className="rounded-2xl border border-white/10 bg-white/5 p-3 space-y-1 text-sm">
          <div className="flex items-center justify-between text-xs">
            <span className={m.severity === 'blocking' ? 'text-rose-300' : 'text-white/50'}>
              {m.severity === 'blocking' ? 'Gêne la compréhension' : 'Mineure'} · {m.category}
            </span>
            {m.occurrences > 1 && <span className="text-amber-300">×{m.occurrences}</span>}
          </div>
          <div className="text-white/50 line-through">{m.original}</div>
          <div className="font-medium text-emerald-300">{m.corrected}</div>
          {m.natural_version && <div className="text-xs text-sky-300">Plus naturel : {m.natural_version}</div>}
          {m.explanation_fr && <div className="text-xs text-white/70">{m.explanation_fr}</div>}
          <div className="flex gap-2 pt-1">
            <ListenButton text={m.corrected} speak={speak} label="Écouter" />
            <ListenButton text={m.corrected} speak={speak} slow label="Lent" />
            {m.natural_version && <ListenButton text={m.natural_version} speak={speak} label="Naturel" />}
            <button onClick={async () => { await eapi('mistakes', { method: 'PATCH', body: { id: m.id, resolved: !resolved } }); void load(); }} className="rounded-lg bg-white/10 px-2 py-1 text-xs">
              {resolved ? 'Rouvrir' : 'Marquer comme acquise'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
