'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { eapi } from '@/components/english/client';
import { LineChart } from '@/components/english/charts';
import { MODES, MODE_LABELS, type Mode, type QuizPrefs } from '@/lib/english/quizEngine';
import ModeBadge from '@/components/english/ModeBadge';

type Dash = {
  count: number; averageScore: number | null; lastScore: number | null; evolution: { date: string; score: number }[];
  successByCategory: Record<string, number>; knowledge: { discover: number; learning: number; consolidate: number; almost: number; mastered: number; toConsolidate: number };
  reviewSeconds: number; totalCostUsd: number;
  history: { id: string; date: string; mode: Mode; status: string; retry: boolean; score20: number | null; pct: number | null; costUsd: number | null; answered: number; total: number }[];
  inProgress: { id: string; mode: Mode; answered: number; total: number } | null;
};
const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const card = 'rounded-2xl border border-white/10 bg-white/5 p-4';

function Hub() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get('from');
  const initialMode = (MODES as readonly string[]).includes(params.get('mode') || '') ? (params.get('mode') as Mode) : 'smart';
  const [dash, setDash] = useState<Dash | null>(null);
  const [prefs, setPrefs] = useState<QuizPrefs | null>(null);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await eapi<{ dashboard: Dash; prefs: QuizPrefs }>('quiz');
      setDash(r.dashboard);
      setPrefs(r.prefs);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function notice(status: 'snoozed' | 'skipped' | 'started') {
    await eapi('quiz', { body: { action: 'notice', status } }).catch(() => undefined);
    if (status !== 'started') router.push('/dashboard/english');
  }
  async function start(m: Mode) {
    setBusy(true); setError(null);
    if (from === 'notif') void notice('started');
    try {
      const { quiz } = await eapi<{ quiz: { id: string } }>('quiz', { body: { action: 'start', mode: m } });
      router.push(`/dashboard/english/quiz/${quiz.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); setBusy(false); }
  }
  async function retry(id: string) {
    setBusy(true); setError(null);
    try {
      const { quiz } = await eapi<{ quiz: { id: string } }>('quiz', { body: { action: 'retry', quizId: id } });
      router.push(`/dashboard/english/quiz/${quiz.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); setBusy(false); }
  }
  async function savePrefs(p: QuizPrefs) {
    setPrefs(p);
    try {
      const r = await eapi<{ prefs: QuizPrefs }>('quiz', { method: 'PUT', body: p });
      setPrefs(r.prefs); setSaved(true); setTimeout(() => setSaved(false), 1500);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
  }

  const lastFailed = dash?.history.find((h) => h.status === 'completed' && !h.retry && h.pct !== null && h.pct < 100);
  return (
    <div className="space-y-4">
      {from === 'notif' && (
        <div className={`${card} border-indigo-400/40 bg-indigo-600/20`}>
          <p className="font-semibold">🎯 Quiz surprise : 20 questions pour tester tes acquis !</p>
          <p className="mt-1 text-sm text-white/70">Le quiz n&apos;est généré qu&apos;au moment où vous le lancez.</p>
          <div className="mt-3 flex gap-2">
            <button disabled={busy} onClick={() => start('smart')} className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold">Commencer</button>
            <button onClick={() => notice('snoozed')} className="rounded-xl border border-white/20 px-4 py-2">Reporter 2 h</button>
            <button onClick={() => notice('skipped')} className="rounded-xl border border-white/20 px-4 py-2">Passer</button>
          </div>
        </div>
      )}
      {error && <p className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm">{error}</p>}

      {dash?.inProgress && (
        <Link href={`/dashboard/english/quiz/${dash.inProgress.id}`} className={`${card} block border-amber-400/40`}>
          ▶ Reprendre le quiz en cours ({MODE_LABELS[dash.inProgress.mode]}) — {dash.inProgress.answered}/{dash.inProgress.total}
        </Link>
      )}

      <section className={card}>
        <h2 className="mb-3 font-semibold">Lancer un quiz</h2>
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`rounded-full border px-3 py-1.5 text-sm ${mode === m ? 'border-indigo-400 bg-indigo-600/40' : 'border-white/10 bg-white/5 text-white/70'}`}>
              {MODE_LABELS[m]}{m === 'smart' ? ' ★' : ''}
            </button>
          ))}
        </div>
        <div className="mt-3"><ModeBadge mode="guided" /></div>
        <button disabled={busy} onClick={() => start(mode)} className="mt-4 w-full rounded-xl bg-indigo-600 py-3 text-lg font-semibold disabled:opacity-50">
          {busy ? 'Préparation…' : 'Lancer un quiz'}
        </button>
        <p className="mt-2 text-xs text-white/50">20 questions tirées de votre propre mémoire pédagogique. Coût marginal très faible (questions locales, IA seulement si nécessaire).</p>
        {lastFailed && <button disabled={busy} onClick={() => retry(lastFailed.id)} className="mt-3 w-full rounded-xl border border-white/20 py-2">Revoir mes erreurs (dernier quiz)</button>}
      </section>

      {dash && (
        <section className={card}>
          <h2 className="mb-3 font-semibold">Tableau de bord</h2>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div>Quiz réalisés<br /><b className="text-lg">{dash.count}</b></div>
            <div>Score moyen<br /><b className="text-lg">{dash.averageScore ?? '–'}/20</b></div>
            <div>Dernier score<br /><b className="text-lg">{dash.lastScore ?? '–'}/20</b></div>
            <div>Temps de révision<br /><b className="text-lg">{Math.round(dash.reviewSeconds / 60)} min</b></div>
            <div>Maîtrisées<br /><b className="text-lg">{dash.knowledge.mastered}</b></div>
            <div>À consolider<br /><b className="text-lg">{dash.knowledge.toConsolidate}</b></div>
            <div>À découvrir<br /><b className="text-lg">{dash.knowledge.discover}</b></div>
            <div>Coût des quiz<br /><b className="text-lg">{dash.totalCostUsd.toFixed(3)} $</b></div>
          </div>
          {dash.evolution.length > 1 && <div className="mt-4"><p className="mb-1 text-xs text-white/60">Évolution des scores (/20)</p><LineChart unit="/20" series={[{ name: 'Score', color: '#818cf8', points: dash.evolution.map((e) => ({ label: e.date.slice(5), value: e.score })) }]} /></div>}
          {Object.keys(dash.successByCategory).length > 0 && (
            <div className="mt-4 space-y-1 text-sm">
              <p className="text-xs text-white/60">Réussite par catégorie</p>
              {Object.entries(dash.successByCategory).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2"><span className="w-28 capitalize">{k}</span><div className="h-2 flex-1 rounded bg-white/10"><div className="h-2 rounded bg-indigo-500" style={{ width: `${v}%` }} /></div><span>{v}%</span></div>
              ))}
            </div>
          )}
        </section>
      )}

      {dash && dash.history.length > 0 && (
        <section className={card}>
          <h2 className="mb-2 font-semibold">Historique</h2>
          <ul className="divide-y divide-white/10 text-sm">
            {dash.history.map((h) => (
              <li key={h.id}><Link href={`/dashboard/english/quiz/${h.id}`} className="flex items-center justify-between py-2">
                <span>{new Date(h.date).toLocaleDateString('fr-FR')} · {MODE_LABELS[h.mode]}{h.retry ? ' (erreurs)' : ''}</span>
                <span>{h.status === 'completed' ? `${h.score20}/20 · ${h.costUsd?.toFixed(3) ?? '–'} $` : `en cours ${h.answered}/${h.total}`}</span>
              </Link></li>
            ))}
          </ul>
        </section>
      )}

      {prefs && (
        <section className={card}>
          <h2 className="mb-2 font-semibold">Quiz surprises {saved && <span className="text-xs text-emerald-300">enregistré</span>}</h2>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.enabled} onChange={(e) => savePrefs({ ...prefs, enabled: e.target.checked })} /> Activer les quiz surprises</label>
          <p className="mt-1 text-xs text-white/50">Les notifications elles-mêmes restent désactivées tant que le cron n&apos;est pas activé.</p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <label>Min / jour<input type="number" min={0} max={6} value={prefs.minPerDay} onChange={(e) => savePrefs({ ...prefs, minPerDay: Number(e.target.value) })} className="w-full rounded bg-white/10 p-1" /></label>
            <label>Max / jour<input type="number" min={0} max={6} value={prefs.maxPerDay} onChange={(e) => savePrefs({ ...prefs, maxPerDay: Number(e.target.value) })} className="w-full rounded bg-white/10 p-1" /></label>
            <label>Écart (min)<input type="number" min={30} max={720} step={30} value={prefs.minIntervalMin} onChange={(e) => savePrefs({ ...prefs, minIntervalMin: Number(e.target.value) })} className="w-full rounded bg-white/10 p-1" /></label>
            <label>Début<input type="time" value={prefs.start || ''} onChange={(e) => savePrefs({ ...prefs, start: e.target.value || null })} className="w-full rounded bg-white/10 p-1" /></label>
            <label>Fin<input type="time" value={prefs.end || ''} onChange={(e) => savePrefs({ ...prefs, end: e.target.value || null })} className="w-full rounded bg-white/10 p-1" /></label>
          </div>
          <p className="mt-1 text-xs text-white/50">Plage vide = plage d&apos;apprentissage des paramètres English Coach.</p>
          <div className="mt-3 flex gap-1">
            {DAYS.map((d, i) => {
              const on = prefs.days.includes(i + 1);
              return <button key={i} onClick={() => { const days = on ? prefs.days.filter((x) => x !== i + 1) : [...prefs.days, i + 1].sort(); savePrefs({ ...prefs, days: days.length ? days : prefs.days }); }} className={`h-8 w-8 rounded-full border text-sm ${on ? 'border-indigo-400 bg-indigo-600/40' : 'border-white/10'}`}>{d}</button>;
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default function QuizPage() {
  return <Suspense fallback={null}><Hub /></Suspense>;
}
