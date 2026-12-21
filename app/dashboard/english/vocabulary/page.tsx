'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { eapi, useSpeech } from '@/components/english/client';
import ListenButton from '@/components/english/ListenButton';
import { VOCAB_CATEGORIES, VOCAB_CATEGORY_LABELS } from '@/lib/english/config';
import ModeBadge from '@/components/english/ModeBadge';

type Item = {
  id: string;
  term: string;
  translation: string;
  example: string;
  category: string;
  mastery: number;
  times_seen: number;
  times_correct: number;
  times_wrong: number;
  next_review_at: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();

// Tolérant : au moins 75 % des mots attendus doivent être présents dans la réponse orale.
function matches(expected: string, said: string) {
  const exp = norm(expected).split(' ').filter(Boolean);
  const got = new Set(norm(said).split(' '));
  if (!exp.length) return false;
  return exp.filter((w) => got.has(w)).length / exp.length >= 0.75;
}

export default function VocabularyPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ term: '', translation: '', example: '', category: 'expressions' });
  const [cards, setCards] = useState<Item[] | null>(null);
  const { speak } = useSpeech(1);

  const load = useCallback(async () => {
    try {
      const q = category ? `?category=${category}` : '';
      setItems((await eapi<{ items: Item[] }>(`vocabulary${q}`)).items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  }, [category]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function add() {
    try {
      await eapi('vocabulary', { body: form });
      setForm({ ...form, term: '', translation: '', example: '' });
      setError(null);
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  }

  async function startFlashcards() {
    const due = (await eapi<{ items: Item[] }>('vocabulary?due=1')).items.slice(0, 10);
    if (!due.length) setError('Aucune expression à réviser pour le moment.');
    else setCards(due);
  }

  if (cards) return <Flashcards cards={cards} onDone={() => { setCards(null); void load(); }} />;

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>}
      <button onClick={startFlashcards} className="w-full rounded-2xl bg-indigo-600 py-3 font-semibold">🎤 Réviser à l&apos;oral (flashcards)</button>
      <Link href="/dashboard/english/quiz?mode=vocab" className="block w-full rounded-2xl border border-indigo-400/50 py-3 text-center font-semibold">🎯 Lancer un quiz</Link>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
        <div className="text-sm font-semibold">Ajouter une expression</div>
        <input value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} placeholder="Expression en anglais" className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm" />
        <input value={form.translation} onChange={(e) => setForm({ ...form, translation: e.target.value })} placeholder="Traduction française" className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm" />
        <input value={form.example} onChange={(e) => setForm({ ...form, example: e.target.value })} placeholder="Exemple professionnel (facultatif)" className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm" />
        <div className="flex gap-2">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="flex-1 rounded-lg bg-white/10 px-2 py-2 text-sm">
            {VOCAB_CATEGORIES.map((c) => <option key={c} value={c}>{VOCAB_CATEGORY_LABELS[c]}</option>)}
          </select>
          <button onClick={add} disabled={!form.term.trim()} className="rounded-lg bg-indigo-600 px-4 text-sm disabled:opacity-40">Ajouter</button>
        </div>
      </div>

      <div className="-mx-3 flex gap-2 overflow-x-auto px-3">
        {['', ...VOCAB_CATEGORIES].map((c) => (
          <button key={c} onClick={() => setCategory(c)} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${category === c ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5'}`}>
            {c ? VOCAB_CATEGORY_LABELS[c as keyof typeof VOCAB_CATEGORY_LABELS] : 'Tout'}
          </button>
        ))}
      </div>

      {items.length === 0 && <div className="text-sm text-white/50">Votre dictionnaire se remplira automatiquement au fil des sessions.</div>}
      {items.map((it) => (
        <div key={it.id} className="rounded-2xl border border-white/10 bg-white/5 p-3 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-medium">{it.term}</div>
              <div className="text-sm text-white/60">{it.translation}</div>
              {it.example && <div className="text-xs italic text-white/40">{it.example}</div>}
            </div>
            <ListenButton text={it.term} speak={speak} />
          </div>
          <div className="flex items-center gap-2 text-xs text-white/50">
            <div className="h-1.5 flex-1 rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${it.mastery}%` }} /></div>
            <span>Maîtrise {it.mastery}%</span>
            <span>✓{it.times_correct} ✗{it.times_wrong}</span>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setCards([it])} className="rounded-lg bg-white/10 px-2 py-1 text-xs">Réviser</button>
            <button onClick={async () => { await eapi(`vocabulary?term=${encodeURIComponent(it.term)}`, { method: 'DELETE' }); void load(); }} className="rounded-lg bg-white/5 px-2 py-1 text-xs text-white/50">Supprimer</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Flashcards({ cards, onDone }: { cards: Item[]; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState<{ said: string; ok: boolean } | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const { speak } = useSpeech(1);
  const card = cards[index];

  async function record(onText: (t: string) => Promise<void>) {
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
          form.append('prompt', card.term);
          const { text } = await eapi<{ text: string }>('stt', { form });
          await onText(text);
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Erreur');
        } finally {
          setBusy(false);
        }
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
    } catch {
      setError('Accès au micro refusé. Autorisez le micro dans les réglages du navigateur.');
    }
  }

  function toggle() {
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      return;
    }
    setError(null);
    void record(async (said) => {
      const ok = matches(card.term, said);
      setResult({ said, ok });
      setRevealed(true);
      if (ok) setScore((s) => s + 1);
      await eapi('vocabulary', { method: 'PATCH', body: { term: card.term, correct: ok } });
    });
  }

  async function selfGrade(ok: boolean) {
    await eapi('vocabulary', { method: 'PATCH', body: { term: card.term, correct: ok } }).catch(() => null);
    if (ok) setScore((s) => s + 1);
    next();
  }

  function next() {
    setRevealed(false);
    setResult(null);
    if (index + 1 >= cards.length) onDone();
    else setIndex(index + 1);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-center"><ModeBadge mode="guided" /></div>
      <div className="text-center text-xs text-white/50">Carte {index + 1}/{cards.length} · {score} réussie(s)</div>
      <div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center space-y-3">
        <div className="text-xs text-white/50">Dites en anglais :</div>
        <div className="text-xl font-semibold">{card.translation || card.term}</div>
        {revealed && (
          <div className="space-y-1">
            <div className="text-lg text-emerald-300">{card.term}</div>
            {card.example && <div className="text-xs italic text-white/50">{card.example}</div>}
            <ListenButton text={card.term} speak={speak} label="Écouter" />
          </div>
        )}
        {result && <div className={`text-sm ${result.ok ? 'text-emerald-300' : 'text-amber-300'}`}>Entendu : « {result.said} » — {result.ok ? 'Bien !' : 'À retravailler'}</div>}
      </div>
      {error && <div className="rounded-xl bg-rose-500/15 p-3 text-sm">{error}</div>}
      {!result && (
        <div className="space-y-2">
          <button onClick={toggle} disabled={busy} className={`w-full rounded-2xl py-4 font-semibold ${recording ? 'bg-rose-600' : 'bg-indigo-600'}`}>
            {busy ? 'Analyse…' : recording ? '⏹ Arrêter' : '🎤 Répondre à l\'oral'}
          </button>
          <p className="text-center text-xs text-sky-200/80">
            Action : {recording ? 'parle, puis touche « Arrêter ».' : revealed ? 'dis si tu savais, ou réessaie à l’oral.' : 'touche « Répondre à l’oral », ou « Voir la réponse ».'}
          </p>
          {!revealed && <button onClick={() => setRevealed(true)} className="w-full rounded-xl bg-white/10 py-2 text-sm">Voir la réponse</button>}
          {revealed && (
            <div className="flex gap-2">
              <button onClick={() => selfGrade(false)} className="flex-1 rounded-xl bg-amber-600/60 py-2 text-sm">Je ne savais pas</button>
              <button onClick={() => selfGrade(true)} className="flex-1 rounded-xl bg-emerald-600/60 py-2 text-sm">Je savais</button>
            </div>
          )}
        </div>
      )}
      {result && <button onClick={next} className="w-full rounded-2xl bg-indigo-600 py-3 font-semibold">{index + 1 >= cards.length ? 'Terminer' : 'Suivante'}</button>}
    </div>
  );
}
