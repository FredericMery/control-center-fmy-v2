'use client';

import Link from 'next/link';
import ListenButton from './ListenButton';

export type ReportData = {
  summaryFr?: string;
  mistakes?: { original: string; corrected: string; natural?: string | null; explanationFr?: string; severity?: string }[];
  newExpressions?: { term: string; translation?: string; example?: string }[];
  toReview?: { term: string; translation?: string }[];
  grammarPoints?: { topic: string; correct: boolean }[];
  recommendations?: string[];
  correctCount?: number;
  exercises?: unknown[];
  indicators?: Record<string, number | undefined>;
  pedagogy?: {
    reliable?: boolean;
    learnerPct?: number | null;
    learnerWords?: number;
    coachWords?: number;
    corrections?: number;
    correctionsRepeated?: number;
    wordsProposed?: number;
    wordsUsed?: number;
    wordsUsedCorrectly?: number;
    wordsWithDifficulty?: number;
  };
};

const LEVEL_LABELS: Record<string, string> = {
  listening: 'Compréhension',
  speaking: 'Expression orale',
  vocabulary: 'Vocabulaire',
  conjugation: 'Conjugaison',
  grammar: 'Grammaire',
  fluency: 'Aisance',
};

export function LevelBars({ values }: { values: Record<string, number | null | undefined> }) {
  return (
    <div className="space-y-2">
      {Object.entries(LEVEL_LABELS).map(([key, label]) => {
        const v = values[key];
        if (typeof v !== 'number') return null;
        return (
          <div key={key}>
            <div className="flex justify-between text-xs text-white/60">
              <span>{label}</span>
              <span>{Math.round(v)}/100</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, Math.max(0, v))}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  report: ReportData;
  title: string;
  assessment?: Record<string, unknown> | null;
  comparison?: { initial: Record<string, unknown>; final: Record<string, unknown> } | null;
  onClose: () => void;
  speak: (text: string, opts?: { slow?: boolean; onPlaying?: () => void; onSource?: (source: 'cache' | 'openai' | 'navigateur') => void }) => Promise<void>;
};

export default function SessionReportView({ report, title, assessment, comparison, onClose, speak }: Props) {
  const a = assessment as { cefr?: string; strengths?: string[]; recurringDifficulties?: string[] } | null;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4">
        <div className="text-xs uppercase tracking-wide text-emerald-300">Bilan · {title}</div>
        <p className="mt-1 text-sm text-white/90">{report.summaryFr || 'Session terminée.'}</p>
        {typeof report.correctCount === 'number' && report.exercises && report.exercises.length > 0 && (
          <p className="mt-1 text-xs text-white/60">{report.correctCount}/{report.exercises.length} bonnes réponses</p>
        )}
      </div>

      {report.pedagogy && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-1 text-sm">
          <div className="font-semibold">Votre temps de parole</div>
          {report.pedagogy.reliable && typeof report.pedagogy.learnerPct === 'number' ? (
            <p className="text-white/80">
              Vous : <b>{report.pedagogy.learnerPct} %</b> · Coach : <b>{100 - report.pedagogy.learnerPct} %</b>
              <span className="text-xs text-white/50"> (estimé d’après le nombre de mots : {report.pedagogy.learnerWords} vs {report.pedagogy.coachWords} ; objectif ≈ 75 %)</span>
            </p>
          ) : (
            <p className="text-xs text-white/50">Session trop courte pour une mesure fiable du temps de parole.</p>
          )}
          <p className="text-white/80">
            Corrections significatives : {report.pedagogy.corrections ?? 0}
            {report.pedagogy.corrections ? ` · reprises correctement : ${report.pedagogy.correctionsRepeated ?? 0}` : ''}
          </p>
          {(report.pedagogy.wordsProposed ?? 0) > 0 && (
            <p className="text-white/80">
              Mots proposés : {report.pedagogy.wordsProposed} · utilisés : {report.pedagogy.wordsUsed ?? 0} · bien utilisés : {report.pedagogy.wordsUsedCorrectly ?? 0}
              {report.pedagogy.wordsWithDifficulty ? ` · avec difficulté : ${report.pedagogy.wordsWithDifficulty}` : ''}
              <span className="block text-xs text-white/50">Un mot seulement affiché n’est pas considéré comme acquis.</span>
            </p>
          )}
        </div>
      )}

      <Link href="/dashboard/english/quiz" className="block rounded-2xl border border-indigo-400/50 py-3 text-center font-semibold">🎯 Lancer un quiz</Link>

      {a?.cefr && (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
          <div className="text-sm font-semibold">Niveau estimé (CECRL) : <span className="text-indigo-300 text-lg">{a.cefr}</span></div>
          <LevelBars values={assessment as Record<string, number>} />
          {a.strengths?.length ? <div className="text-xs text-emerald-300">Points forts : {a.strengths.join(' · ')}</div> : null}
          {a.recurringDifficulties?.length ? <div className="text-xs text-amber-300">À travailler : {a.recurringDifficulties.join(' · ')}</div> : null}
          <p className="text-xs text-white/50">Estimation indicative, établie à partir de cette évaluation uniquement.</p>
        </div>
      )}

      {comparison && <Comparison initial={comparison.initial} final={comparison.final} />}

      {!!report.mistakes?.length && (
        <Section title="Corrections">
          {report.mistakes.map((m, i) => (
            <div key={i} className="rounded-xl bg-white/5 p-3 text-sm space-y-1">
              <div className="text-white/50 line-through">{m.original}</div>
              <div className="text-emerald-300 font-medium">{m.corrected}</div>
              {m.natural && <div className="text-sky-300 text-xs">Plus naturel : {m.natural}</div>}
              {m.explanationFr && <div className="text-xs text-white/70">{m.explanationFr}</div>}
              <div className="flex flex-wrap items-start gap-2 pt-1">
                <ListenButton text={m.corrected} speak={speak} label="Écouter" />
                <ListenButton text={m.corrected} speak={speak} slow label="Lent" />
                {m.natural && <ListenButton text={m.natural} speak={speak} label="Version naturelle" />}
              </div>
            </div>
          ))}
        </Section>
      )}

      {!!report.newExpressions?.length && (
        <Section title="Nouvelles expressions (ajoutées à votre dictionnaire)">
          {report.newExpressions.map((e, i) => (
            <div key={i} className="flex items-start justify-between gap-2 rounded-xl bg-white/5 p-3 text-sm">
              <div>
                <div className="font-medium">{e.term}</div>
                <div className="text-xs text-white/60">{e.translation}</div>
                {e.example && <div className="text-xs text-white/40 italic">{e.example}</div>}
              </div>
              <div className="flex flex-col gap-1 items-end">
                <ListenButton text={e.term} speak={speak} />
                {e.example && <ListenButton text={e.example} speak={speak} label="Exemple" />}
              </div>
            </div>
          ))}
        </Section>
      )}

      {!!report.toReview?.length && (
        <Section title="À revoir (reprogrammé automatiquement)">
          <div className="flex flex-wrap gap-2">
            {report.toReview.map((e, i) => (
              <span key={i} className="rounded-full bg-amber-500/20 px-3 py-1 text-xs">{e.term}</span>
            ))}
          </div>
        </Section>
      )}

      {!!report.recommendations?.length && (
        <Section title="Prochaines sessions">
          <ul className="list-disc pl-5 text-sm text-white/80 space-y-1">
            {report.recommendations.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </Section>
      )}

      <button onClick={onClose} className="w-full rounded-2xl bg-indigo-600 py-3 font-semibold">Retour à Aujourd&apos;hui</button>
    </div>
  );
}

function Comparison({ initial, final }: { initial: Record<string, unknown>; final: Record<string, unknown> }) {
  const keys = Object.keys(LEVEL_LABELS);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
      <div className="text-sm font-semibold">Niveau initial → final : {String(initial.cefr)} → {String(final.cefr)}</div>
      {keys.map((k) => {
        const i = Number(initial[k]);
        const f = Number(final[k]);
        if (Number.isNaN(i) || Number.isNaN(f)) return null;
        const diff = f - i;
        return (
          <div key={k} className="flex justify-between text-sm">
            <span className="text-white/70">{LEVEL_LABELS[k]}</span>
            <span>{i} → {f} <span className={diff >= 0 ? 'text-emerald-300' : 'text-amber-300'}>({diff >= 0 ? '+' : ''}{diff})</span></span>
          </div>
        );
      })}
      <p className="text-xs text-white/50">Progrès observés sur vos échanges, sans garantie de niveau linguistique.</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-semibold text-white/80">{title}</div>
      {children}
    </div>
  );
}
