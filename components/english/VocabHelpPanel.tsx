'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { eapi } from './client';
import { suggestVocab, type HelpItem, type KnownWord } from '@/lib/english/vocabHelp';

type Props = {
  question: string | null;
  canPlay: boolean;
  speak: (text: string) => Promise<unknown> | void;
  onVisibleChange: (visible: boolean) => void;
  onProposed: (items: HelpItem[]) => void;
};

const STORAGE_KEY = 'english-vocab-help';

// « Vocabulaire pour t'aider » : sélection locale (aucun appel IA), jamais une réponse complète à lire.
export default function VocabHelpPanel({ question, canPlay, speak, onVisibleChange, onProposed }: Props) {
  const [visible, setVisible] = useState(true);
  const [known, setKnown] = useState<KnownWord[]>([]);
  const [cefr, setCefr] = useState<string | null>(null);
  const reported = useRef('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.localStorage.getItem(STORAGE_KEY) === 'off') setVisible(false);
    eapi<{ items: KnownWord[]; cefr?: string | null }>('vocabulary')
      .then((r) => {
        setKnown(r.items || []);
        setCefr(r.cefr ?? null);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => onVisibleChange(visible), [visible, onVisibleChange]);

  const items = useMemo(() => (question ? suggestVocab({ question, cefr, known }) : []), [question, cefr, known]);

  useEffect(() => {
    if (!visible || !items.length || reported.current === question) return;
    reported.current = question || '';
    onProposed(items);
  }, [items, visible, question, onProposed]);

  function toggle() {
    const next = !visible;
    setVisible(next);
    window.localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
  }

  if (!question) return null;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">Vocabulaire pour t’aider</div>
        <button onClick={toggle} className="rounded-lg bg-white/10 px-2 py-1 text-xs">
          {visible ? 'Masquer' : 'Afficher'}
        </button>
      </div>
      {visible && items.length > 0 && (
        <ul className="mt-2 space-y-1">
          {items.map((it) => (
            <li key={it.term} className="flex items-center justify-between gap-2 text-sm">
              <span>
                <b>{it.term}</b>
                {it.translation && <span className="text-white/60"> : {it.translation}</span>}
                {it.origin === 'consolidate' && <span className="ml-1 text-xs text-amber-300">à consolider</span>}
              </span>
              <button
                disabled={!canPlay}
                onClick={() => void speak(it.term)}
                aria-label={`Écouter ${it.term}`}
                className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs disabled:opacity-30"
              >
                🔊
              </button>
            </li>
          ))}
        </ul>
      )}
      {visible && <div className="mt-1 text-[11px] text-white/40">Écoute disponible quand c’est à vous de parler. Ces mots sont des pistes, pas la réponse.</div>}
    </div>
  );
}
