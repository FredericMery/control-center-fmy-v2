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

  // Une seule ligne fine : bouton 📖 pour masquer/afficher + mots défilables.
  return (
    <div className="mb-1.5 flex items-center gap-1.5">
      <button
        onClick={toggle}
        aria-label={visible ? 'Masquer le vocabulaire' : 'Afficher le vocabulaire'}
        className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs text-white/80"
      >
        📖 {visible ? '✕' : 'Vocabulaire'}
      </button>
      {visible && items.length > 0 && (
        <ul className="flex min-w-0 flex-nowrap gap-1.5 overflow-x-auto [-webkit-overflow-scrolling:touch] [scrollbar-width:none]">
          {items.map((it) => (
            <li key={it.term} className="flex shrink-0 items-center gap-1 rounded-lg bg-white/10 py-0.5 pl-2 pr-0.5">
              <span className="whitespace-nowrap text-xs leading-tight">
                <span className="font-semibold">{it.term}</span>
                <span className={`ml-1 ${it.origin === 'consolidate' ? 'text-amber-300' : 'text-white/60'}`}>{it.translation || ''}</span>
              </span>
              <button
                disabled={!canPlay}
                onClick={() => void speak(it.term)}
                aria-label={`Écouter ${it.term}`}
                className="h-6 w-6 shrink-0 rounded-md text-xs disabled:opacity-30"
              >
                🔊
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
