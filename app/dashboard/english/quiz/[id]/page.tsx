'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { eapi, useSpeech } from '@/components/english/client';
import ListenButton from '@/components/english/ListenButton';
import { gradeAnswer, MODE_LABELS, type Mode } from '@/lib/english/quizEngine';
import ModeBadge from '@/components/english/ModeBadge';

type Ans = { correct: boolean; verdict: string; errorKind: string | null; answer: string; feedback?: string; expected: string; explanation?: string; example?: string };
type Q = { index: number; type: string; category: string; prompt: string; options?: string[]; input: 'text' | 'choice' | 'voice'; audioText?: string; answer: Ans | null };
type Result = {
  score20: number; pct: number; durationSec: number; costUsd: number | null; byCategory: Record<string, { total: number; correct: number }>;
  mastered: string[]; toConsolidate: string[]; persistent: string[]; wrongList: { index: number; prompt: string; answer: string; expected: string; explanation: string }[];
};
type Quiz = { id: string; mode: Mode; status: 'in_progress' | 'completed'; total: number; answered: number; note: string | null; questions: Q[]; result: Result | null };

const card = 'rounded-2xl border border-white/10 bg-white/5 p-4';
const KIND: Record<string, string> = { grammaire: 'Erreur de grammaire', vocabulaire: 'Erreur de vocabulaire', faute_de_frappe: 'Simple faute de frappe', formulation: 'Formulation moins naturelle', sens: 'Contresens' };

export default function QuizPlayer() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { speak } = useSpeech(1);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retype, setRetype] = useState('');
  const [retypeOk, setRetypeOk] = useState<boolean | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const load = useCallback(async () => {
    try {
      const { quiz: q } = await eapi<{ quiz: Quiz }>(`quiz?id=${id}`);
      setQuiz(q);
      setCurrent((c) => c ?? (q.questions.find((x) => !x.answer)?.index ?? q.total - 1));
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const q = quiz && current !== null ? quiz.questions[current] : null;

  // Lecture automatique impossible sur iOS sans geste : l'utilisateur touche « Écouter ».
  async function send(answer: string, via: 'text' | 'voice' | 'choice' | 'skip') {
    if (!quiz || !q || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await eapi<{ quiz: Quiz }>('quiz', { body: { action: 'answer', quizId: quiz.id, index: q.index, answer, via } });
      setQuiz(r.quiz);
      setText(''); setRetype(''); setRetypeOk(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur réseau : votre réponse n\u2019a pas été perdue, réessayez.'); }
    finally { setBusy(false); }
  }

  async function record() {
    if (recording) { recRef.current?.stop(); setRecording(false); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (e) => chunks.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setBusy(true);
        try {
          const form = new FormData();
          // Safari iPhone enregistre en MP4/AAC : le nom de fichier doit correspondre au vrai format.
          const mime = (rec.mimeType || chunks.current[0]?.type || 'audio/webm').split(';')[0];
          const ext = mime.includes('mp4') || mime.includes('aac') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
          form.append('audio', new Blob(chunks.current, { type: mime }), `audio.${ext}`);
          const { text: said } = await eapi<{ text: string }>('stt', { form });
          setBusy(false);
          await send(said, 'voice');
        } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); setBusy(false); }
      };
      rec.start(); recRef.current = rec; setRecording(true);
    } catch { setError('Accès au micro refusé. Autorisez le micro ou répondez par écrit.'); }
  }

  async function finish() {
    if (!quiz) return;
    setBusy(true);
    try { const r = await eapi<{ quiz: Quiz }>('quiz', { body: { action: 'finish', quizId: quiz.id } }); setQuiz(r.quiz); }
    catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
    finally { setBusy(false); }
  }
  async function retry() {
    if (!quiz) return;
    setBusy(true);
    try { const r = await eapi<{ quiz: { id: string } }>('quiz', { body: { action: 'retry', quizId: quiz.id } }); router.push(`/dashboard/english/quiz/${r.quiz.id}`); setTimeout(() => location.reload(), 50); }
    catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); setBusy(false); }
  }

  if (!quiz) return <p className="text-white/60">{error || 'Chargement…'}</p>;

  if (quiz.status === 'completed' && quiz.result) {
    const r = quiz.result;
    return (
      <div className="space-y-4">
        <section className={`${card} text-center`}>
          <p className="text-sm text-white/60">{MODE_LABELS[quiz.mode]}</p>
          <p className="text-5xl font-bold">{r.score20}<span className="text-2xl text-white/50">/20</span></p>
          <p className="mt-1">{r.pct}% de réussite · {Math.floor(r.durationSec / 60)} min {r.durationSec % 60} s</p>
          <p className="text-sm text-white/60">{quiz.questions.filter((x) => x.answer?.correct).length} bonnes · {quiz.questions.filter((x) => !x.answer?.correct).length} à revoir · coût {r.costUsd !== null ? `${r.costUsd.toFixed(4)} $` : 'non disponible'}</p>
        </section>
        <section className={card}>
          <h2 className="mb-2 font-semibold">Par catégorie</h2>
          {Object.entries(r.byCategory).map(([k, v]) => <p key={k} className="text-sm capitalize">{k} : {v.correct}/{v.total}</p>)}
        </section>
        <section className={card}>
          <p className="text-sm">✅ Maîtrisées / presque acquises : {r.mastered.join(', ') || '—'}</p>
          <p className="mt-1 text-sm">🔁 À consolider : {r.toConsolidate.join(', ') || '—'}</p>
          <p className="mt-1 text-sm">⚠️ Difficultés persistantes : {r.persistent.join(', ') || '—'}</p>
        </section>
        {r.wrongList.length > 0 && (
          <section className={card}>
            <h2 className="mb-2 font-semibold">Erreurs et corrections</h2>
            <ul className="space-y-3 text-sm">
              {r.wrongList.map((w) => (
                <li key={w.index}><p className="text-white/70">{w.prompt}</p><p>Votre réponse : <span className="text-red-300">{w.answer || '—'}</span></p><p>Correct : <span className="text-emerald-300">{w.expected}</span></p>{w.explanation && <p className="text-white/60">{w.explanation}</p>}</li>
              ))}
            </ul>
            <button disabled={busy} onClick={retry} className="mt-4 w-full rounded-xl bg-indigo-600 py-3 font-semibold">Revoir mes erreurs</button>
            <p className="mt-1 text-xs text-white/50">Un quiz ciblé ne modifie pas la note de ce quiz.</p>
          </section>
        )}
        <Link href="/dashboard/english/quiz" className="block rounded-xl border border-white/20 py-3 text-center">Retour aux quiz</Link>
      </div>
    );
  }

  const allAnswered = quiz.answered >= quiz.total;
  const a = q?.answer || null;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2"><ModeBadge mode="guided" /></div>
      <div>
        <div className="flex justify-between text-sm text-white/60"><span>Question {(current ?? 0) + 1} / {quiz.total}</span><span>{MODE_LABELS[quiz.mode]}</span></div>
        <div className="mt-1 h-2 rounded bg-white/10"><div className="h-2 rounded bg-indigo-500" style={{ width: `${(quiz.answered / quiz.total) * 100}%` }} /></div>
      </div>
      {quiz.note && <p className="rounded-xl bg-amber-500/10 p-2 text-xs text-amber-200">{quiz.note}</p>}
      {error && <p className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm">{error}</p>}

      {q && (
        <section className={card}>
          <p className="text-xs uppercase text-white/40">{q.category}</p>
          <p className="mt-1 text-lg font-medium">{q.prompt}</p>
          {q.audioText && <div className="mt-2"><ListenButton text={q.audioText} speak={speak} label="Écouter" /></div>}

          {!a && (
            <div className="mt-4 space-y-3">
              {q.input === 'choice' && q.options?.map((o) => (
                <button key={o} disabled={busy} onClick={() => send(o, 'choice')} className="block w-full rounded-xl border border-white/15 bg-white/5 p-3 text-left active:bg-indigo-600/30">{o}</button>
              ))}
              {q.input === 'text' && (
                <>
                  <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim() && send(text, 'text')} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Votre réponse" className="w-full rounded-xl bg-white/10 p-3 text-base" />
                  <button disabled={busy || !text.trim()} onClick={() => send(text, 'text')} className="w-full rounded-xl bg-indigo-600 py-3 font-semibold disabled:opacity-40">Valider</button>
                </>
              )}
              {q.input === 'voice' && (
                <button disabled={busy} onClick={record} className={`w-full rounded-xl py-4 text-lg font-semibold ${recording ? 'bg-red-600' : 'bg-indigo-600'}`}>{recording ? '■ Terminer' : '🎙️ Répondre à voix haute'}</button>
              )}
              <p className="text-xs text-sky-200/80">
                Action : {q.input === 'voice' ? (recording ? 'parle, puis touche « Terminer » pour valider.' : 'touche « Répondre à voix haute », parle, puis termine l’enregistrement.') : q.input === 'text' ? 'écris ta réponse puis touche « Valider ».' : 'choisis une réponse.'}
              </p>
              {busy && <p className="text-sm text-white/60">Correction…</p>}
              <button disabled={busy} onClick={() => send('', 'skip')} className="text-sm text-white/50 underline">Je ne sais pas</button>
            </div>
          )}

          {a && (
            <div className="mt-4 space-y-2">
              <p className={`font-semibold ${a.correct ? 'text-emerald-300' : 'text-amber-300'}`}>
                {a.verdict === 'typo' ? '✅ Juste, à une faute de frappe près' : a.verdict === 'acceptable' ? '✅ Acceptable (une formulation plus naturelle existe)' : a.correct ? '✅ Bonne réponse' : 'À revoir, pas de souci :'}
              </p>
              {a.answer && <p className="text-sm text-white/60">Votre réponse : {a.answer}</p>}
              <p className="flex items-center gap-2">Correct : <b>{a.expected}</b> {!['mcq'].includes(q.type) && <ListenButton text={a.expected} speak={speak} label="Écouter" />}</p>
              {!a.correct && a.errorKind && <p className="text-sm text-white/70">{KIND[a.errorKind] || ''}</p>}
              {(a.feedback || a.explanation) && <p className="text-sm text-white/70">{a.feedback || a.explanation}</p>}
              {a.example && <p className="text-sm italic text-white/60">Exemple : {a.example}</p>}
              {!a.correct && (
                <div className="space-y-2 rounded-xl bg-white/5 p-3">
                  <p className="text-sm">Reformulez la bonne réponse (entraînement, sans note) :</p>
                  <input value={retype} onChange={(e) => { setRetype(e.target.value); setRetypeOk(null); }} className="w-full rounded-lg bg-white/10 p-2" />
                  <button onClick={() => setRetypeOk(gradeAnswer({ type: 'fr_en', category: 'vocabulaire', expected: [a.expected] }, retype).correct)} className="rounded-lg border border-white/20 px-3 py-1 text-sm">Vérifier</button>
                  {retypeOk !== null && <span className="ml-2 text-sm">{retypeOk ? '👍 Parfait' : 'Presque, regardez la correction ci-dessus'}</span>}
                </div>
              )}
              <p className="text-xs text-white/40">{a.correct ? '' : 'Cette notion sera reposée prochainement.'}</p>
              {allAnswered ? (
                <button disabled={busy} onClick={finish} className="w-full rounded-xl bg-emerald-600 py-3 font-semibold">Voir mon bilan</button>
              ) : (
                <button onClick={() => { setRetype(''); setRetypeOk(null); setCurrent(quiz.questions.find((x) => !x.answer)?.index ?? current); }} className="w-full rounded-xl bg-indigo-600 py-3 font-semibold">Question suivante</button>
              )}
            </div>
          )}
        </section>
      )}
      <Link href="/dashboard/english/quiz" className="block text-center text-sm text-white/50">Quitter (progression sauvegardée)</Link>
    </div>
  );
}
