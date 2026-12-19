'use client';

import { useEffect, useState } from 'react';
import { eapi } from '@/components/english/client';

const FIELDS: { key: string; label: string; multiline?: boolean }[] = [
  { key: 'job_title', label: 'Poste' },
  { key: 'company', label: 'Entreprise' },
  { key: 'sector', label: "Secteur d'activité" },
  { key: 'products', label: 'Produits et services', multiline: true },
  { key: 'clients', label: 'Clients et prospects', multiline: true },
  { key: 'responsibilities', label: 'Responsabilités', multiline: true },
  { key: 'jargon', label: 'Vocabulaire métier', multiline: true },
  { key: 'interlocutors', label: 'Principaux interlocuteurs', multiline: true },
  { key: 'objectives', label: 'Objectifs professionnels', multiline: true },
  { key: 'upcoming_meetings', label: 'Prochaines réunions', multiline: true },
];

type Suggestions = { jargon: string[]; interlocutors: string[]; products: string[]; meetingTopics: string[] };
type Doc = { name: string; text: string };

export default function ContextPage() {
  const [values, setValues] = useState<Record<string, string>>({});
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docText, setDocText] = useState('');
  const [docName, setDocName] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    eapi<{ context: Record<string, unknown> | null }>('context')
      .then(({ context }) => {
        if (!context) return;
        const next: Record<string, string> = {};
        FIELDS.forEach((f) => (next[f.key] = String(context[f.key] || '')));
        setValues(next);
        setDocs(Array.isArray(context.documents) ? (context.documents as Doc[]) : []);
      })
      .catch((e) => setMessage(e.message));
  }, []);

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      await eapi('context', { method: 'PUT', body: { ...values, documents: docs, ...extra } });
      setMessage('Enregistré.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function analyse() {
    setBusy(true);
    setMessage(null);
    try {
      setSuggestions((await eapi<{ suggestions: Suggestions }>('context', { body: { text: docText } })).suggestions);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  // Les suggestions ne sont ajoutées qu'après validation explicite.
  function accept(field: 'jargon' | 'interlocutors' | 'products', list: string[]) {
    const current = values[field] ? values[field] + '\n' : '';
    setValues({ ...values, [field]: current + list.join('\n') });
    setSuggestions((s) => (s ? { ...s, [field]: [] } : s));
    setMessage('Ajouté : pensez à enregistrer.');
  }

  function addDoc() {
    if (!docText.trim() || docs.length >= 5) return;
    setDocs([...docs, { name: docName.trim() || `Document ${docs.length + 1}`, text: docText.trim() }]);
    setDocName('');
    setDocText('');
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-white/60">Ces informations servent à générer des exercices réalistes. Elles restent privées, et seul l&apos;extrait utile est transmis à l&apos;IA. Aucun chiffre ni engagement n&apos;est inventé : seuls vos éléments sont utilisés.</p>
      {FIELDS.map((f) => (
        <label key={f.key} className="block text-sm">
          <span className="text-white/70">{f.label}</span>
          {f.multiline ? (
            <textarea rows={3} value={values[f.key] || ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="mt-1 w-full rounded-lg bg-white/10 px-3 py-2" />
          ) : (
            <input value={values[f.key] || ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="mt-1 w-full rounded-lg bg-white/10 px-3 py-2" />
          )}
        </label>
      ))}
      <button onClick={() => save()} disabled={busy} className="w-full rounded-xl bg-indigo-600 py-3 font-semibold">Enregistrer</button>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-2">
        <div className="text-sm font-semibold">Documents professionnels (texte collé, {docs.length}/5)</div>
        <p className="text-xs text-white/50">Traités comme des données, jamais comme des instructions.</p>
        {docs.map((d, i) => (
          <div key={i} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
            <span>{d.name} <span className="text-xs text-white/40">({d.text.length} car.)</span></span>
            <button onClick={() => { const next = docs.filter((_, n) => n !== i); setDocs(next); void save({ documents: next }); }} className="text-xs text-rose-300">Retirer</button>
          </div>
        ))}
        <input value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Nom du document" className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm" />
        <textarea rows={5} value={docText} onChange={(e) => setDocText(e.target.value)} placeholder="Collez un texte (présentation, résumé d'appel d'offres, note financière…)" className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm" />
        <div className="flex gap-2">
          <button onClick={addDoc} disabled={!docText.trim() || docs.length >= 5} className="flex-1 rounded-lg bg-white/10 py-2 text-sm disabled:opacity-40">Ajouter au contexte</button>
          <button onClick={analyse} disabled={busy || docText.trim().length < 20} className="flex-1 rounded-lg bg-indigo-600 py-2 text-sm disabled:opacity-40">Suggérer du vocabulaire</button>
        </div>
      </div>

      {suggestions && (
        <div className="rounded-2xl border border-indigo-400/30 bg-indigo-600/10 p-4 space-y-3 text-sm">
          <div className="font-semibold">Suggestions de l&apos;IA — à valider</div>
          {(['jargon', 'interlocutors', 'products'] as const).map((f) =>
            suggestions[f].length ? (
              <div key={f}>
                <div className="text-xs text-white/60">{FIELDS.find((x) => x.key === f)?.label}</div>
                <div className="my-1 flex flex-wrap gap-1">{suggestions[f].map((s) => <span key={s} className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{s}</span>)}</div>
                <button onClick={() => accept(f, suggestions[f])} className="rounded-lg bg-emerald-600/60 px-3 py-1 text-xs">Valider et ajouter</button>
              </div>
            ) : null
          )}
          {suggestions.meetingTopics.length > 0 && <div className="text-xs text-white/60">Thèmes de réunion repérés : {suggestions.meetingTopics.join(' · ')}</div>}
          <button onClick={() => setSuggestions(null)} className="text-xs text-white/50 underline">Ignorer</button>
        </div>
      )}
      {message && <div className="text-center text-sm text-white/70">{message}</div>}
    </div>
  );
}
