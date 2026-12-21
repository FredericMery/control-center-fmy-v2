'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { eapi, minutes } from '@/components/english/client';
import { enablePushNotifications } from '@/components/english/push';
import { LevelBars } from '@/components/english/SessionReportView';
import { SESSION_KIND_LABELS } from '@/lib/english/config';
import NextExerciseCard from '@/components/english/NextExerciseCard';
import ModeBadge from '@/components/english/ModeBadge';
import { modeForKind } from '@/lib/english/interactionMode';

type Dashboard = {
  onboardingNeeded: boolean;
  profile: { cefr?: string; listening?: number; speaking?: number } | null;
  program: { id: string; days: number; day: number | null; completed: boolean; kind: string } | null;
  plan: { theme: string; objectives: string[] } | null;
  nextSessionAt: string | null;
  pendingSession: { id: string; kind: string; title: string; objective: string; status: string } | null;
  today: { sessions: number; learningSec: number; speakingSec: number; goalMinutes: number };
  totals: { vocabulary: number; mastered: number; dueNow: number };
  progress: { conjugation: number | null; comprehension: number | null; speaking: number | null };
  difficulties: string[];
  cost: { spentUsd: number; budgetUsd: number; reservedUsd?: number; programSpentUsd?: number | null; programTargetUsd?: number | null; programProjectedUsd?: number | null; programAlert?: boolean };
  notifications: { enabled: boolean; subscribed: boolean; timezone: string };
};

export default function EnglishTodayPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await eapi<Dashboard>('dashboard'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function enablePush() {
    const result = await enablePushNotifications();
    setNotice(result.message);
    if (result.ok) {
      await eapi('settings', { method: 'PUT', body: { enabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
      void load();
    }
  }

  if (error) return <div className="rounded-xl bg-rose-500/15 p-4 text-sm">{error}</div>;
  if (!data) return <div className="animate-pulse text-white/50">Chargement…</div>;

  const goalPct = Math.min(100, Math.round((minutes(data.today.learningSec) / Math.max(data.today.goalMinutes, 1)) * 100));

  return (
    <div className="space-y-4">
      {data.onboardingNeeded ? (
        <div className="rounded-2xl border border-indigo-400/40 bg-indigo-600/20 p-5 space-y-3">
          <div className="text-lg font-bold">Bienvenue dans English Coach</div>
          <p className="text-sm text-white/80">
            Commencez par une évaluation orale de 10 à 15 minutes. Votre coach établira votre profil (niveau CECRL, oral, vocabulaire, conjugaison) et générera votre programme personnalisé de 15 jours.
          </p>
          <Link href="/dashboard/english/assessment" className="block rounded-xl bg-indigo-600 py-3 text-center font-semibold">Démarrer l&apos;évaluation initiale</Link>
          <Link href="/dashboard/english/context" className="block text-center text-sm text-white/60 underline">Renseigner d&apos;abord mon univers professionnel</Link>
        </div>
      ) : (
        <>
        <NextExerciseCard />
        <Link href="/dashboard/english/coach" className="block rounded-2xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 py-5 text-center text-lg font-bold shadow-lg">
          🎙️ Parler avec mon coach
        </Link>
        </>
      )}

      {data.pendingSession && !data.onboardingNeeded && (
        <Link href={`/dashboard/english/session/${data.pendingSession.id}`} className="block rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
          <div className="text-xs uppercase text-amber-300">Session en attente</div>
          <div className="font-semibold">{data.pendingSession.title}</div>
          <div className="text-sm text-white/70">{data.pendingSession.objective}</div>
          <div className="mt-1 text-sm text-amber-200">Commencer maintenant →</div>
        </Link>
      )}

      {!data.notifications.subscribed && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm space-y-2">
          <div>🔔 Activez les rappels pour que votre coach vous sollicite tout au long de la journée, même application fermée.</div>
          <button onClick={enablePush} className="rounded-xl bg-indigo-600 px-4 py-2 font-medium">Activer les notifications</button>
          {notice && <div className="text-xs text-white/70">{notice}</div>}
        </div>
      )}
      {data.notifications.subscribed && !data.notifications.enabled && (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm">
          Notifications suspendues. <Link className="underline" href="/dashboard/english/settings">Les réactiver</Link>
        </div>
      )}

      {data.program && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="text-xs text-white/50">
            {data.program.completed ? 'Programme terminé' : `Jour ${data.program.day} / ${data.program.days}`}
          </div>
          <div className="font-semibold">{data.plan?.theme || (data.program.completed ? 'Évaluation finale réalisée ?' : '—')}</div>
          {data.plan?.objectives?.length ? <ul className="mt-1 list-disc pl-5 text-sm text-white/70">{data.plan.objectives.map((o) => <li key={o}>{o}</li>)}</ul> : null}
          {data.program.completed && <Link href="/dashboard/english/program" className="mt-2 inline-block text-sm underline">Voir la suite (consolidation 30 jours)</Link>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Prochaine session" value={data.nextSessionAt ? new Date(data.nextSessionAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—'} />
        <Stat label="Sessions aujourd'hui" value={String(data.today.sessions)} />
        <Stat label="Temps d'apprentissage" value={`${minutes(data.today.learningSec)} min`} />
        <Stat label="Temps de conversation orale" value={`${minutes(data.today.speakingSec)} min`} />
        <Stat label="Expressions maîtrisées" value={`${data.totals.mastered} / ${data.totals.vocabulary}`} />
        <Stat label="À réviser maintenant" value={String(data.totals.dueNow)} />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
        <div className="flex justify-between text-sm"><span>Objectif quotidien</span><span>{minutes(data.today.learningSec)} / {data.today.goalMinutes} min</span></div>
        <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${goalPct}%` }} /></div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
        <div className="text-sm font-semibold">Progression</div>
        {data.profile?.cefr && <div className="text-sm text-white/70">Niveau estimé : <b className="text-indigo-300">{data.profile.cefr}</b></div>}
        <LevelBars values={{ conjugation: data.progress.conjugation, listening: data.progress.comprehension, speaking: data.progress.speaking }} />
        {data.progress.conjugation === null && data.progress.comprehension === null && data.progress.speaking === null && (
          <div className="text-xs text-white/50">Les indicateurs apparaîtront après vos premières sessions.</div>
        )}
      </div>

      {data.difficulties.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold mb-2">Principales difficultés à travailler</div>
          <div className="flex flex-wrap gap-2">{data.difficulties.map((d, i) => <span key={i} className="rounded-full bg-amber-500/20 px-3 py-1 text-xs">{d}</span>)}</div>
        </div>
      )}

      {!data.onboardingNeeded && (
        <div className="grid grid-cols-2 gap-2">
          {(['review', 'listening', 'translation', 'pronunciation'] as const).map((k) => (
            <Link key={k} href={`/dashboard/english/coach?kind=${k}`} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-center text-sm">
              {SESSION_KIND_LABELS[k]}
              <ModeBadge mode={modeForKind(k)} compact className="mt-1 block w-fit mx-auto" />
            </Link>
          ))}
          <Link href="/dashboard/english/report" className="col-span-2 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-center text-sm">📊 Bilan du jour</Link>
        </div>
      )}

      <Link href="/dashboard/english/quiz" className="block rounded-2xl border border-indigo-400/40 bg-indigo-600/15 p-4">
        <div className="font-semibold">🎯 Quiz</div>
        <div className="text-sm text-white/70">20 questions sur vos propres acquis et erreurs. Lancer un quiz</div>
      </Link>

      <div className="text-center text-xs text-white/40">Consommation IA aujourd&apos;hui : {data.cost.spentUsd.toFixed(2)} / {data.cost.budgetUsd.toFixed(2)} USD{data.cost.reservedUsd ? ` (+${data.cost.reservedUsd.toFixed(2)} réservés)` : ''}</div>
      <div className="text-center text-xs"><Link href="/dashboard/english/budget" className="text-indigo-300 underline">Voir le détail du budget</Link></div>
      {data.cost.programTargetUsd != null && data.cost.programSpentUsd != null ? (
        <div className={`text-center text-xs ${data.cost.programAlert ? 'text-amber-300' : 'text-white/40'}`}>
          Programme : {data.cost.programSpentUsd.toFixed(2)} USD dépensés, objectif {data.cost.programTargetUsd.toFixed(0)} USD
          {data.cost.programProjectedUsd != null ? `, projection ${data.cost.programProjectedUsd.toFixed(0)} USD` : ''}
          {data.cost.programAlert ? ' — alerte 80 % atteinte' : ''}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="text-xs text-white/50">{label}</div>
      <div className="text-xl font-bold">{value}</div>
    </div>
  );
}
