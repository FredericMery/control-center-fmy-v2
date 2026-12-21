'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi } from '@/components/english/client';
import { PRIORITY_VERBS } from '@/lib/english/config';
import ModeBadge from '@/components/english/ModeBadge';

type Grammar = { topic: string; kind: string; attempts: number; mastery: number };

export default function ConjugationPage() {
  const [grammar, setGrammar] = useState<Grammar[]>([]);

  useEffect(() => {
    eapi<{ grammar: Grammar[] }>('progress').then((r) => setGrammar(r.grammar)).catch(() => null);
  }, []);

  const mastery = (verb: string) => grammar.find((g) => g.topic.toLowerCase().includes(verb))?.mastery;
  const conjugation = grammar.filter((g) => g.kind === 'conjugation');

  return (
    <div className="space-y-4">
      <ModeBadge mode="guided" />
      <p className="text-sm text-white/60">Les verbes les plus utiles en contexte professionnel : présent, passé, futur, conditionnel, questions, négations, puis une phrase métier. Le coach fait comprendre les différences entre les temps.</p>
      <Link href="/dashboard/english/coach?kind=conjugation&topic=temps" className="block rounded-2xl bg-indigo-600 py-3 text-center font-semibold">Session de conjugaison (adaptée à vos erreurs)</Link>
      {conjugation.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
          <div className="text-sm font-semibold">Votre progression par point travaillé</div>
          {conjugation.map((g) => (
            <div key={g.topic}>
              <div className="flex justify-between text-xs text-white/60"><span>{g.topic}</span><span>{g.mastery}%</span></div>
              <div className="h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${g.mastery}%` }} /></div>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {PRIORITY_VERBS.map((v) => {
          const m = mastery(v);
          return (
            <Link key={v} href={`/dashboard/english/coach?kind=conjugation&topic=${v}`} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3">
              <div className="font-medium">to {v}</div>
              <div className="text-xs text-white/50">{typeof m === 'number' ? `Maîtrise ${m}%` : 'Pas encore travaillé'}</div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
