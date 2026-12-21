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

  // Masqué : une seule petite ligne pour réafficher.
  if (!visible) {
    return (
      <button onClick={toggle} className="mb-2 flex w-full items-center justify-between rounded-lg bg-white/5 px-3 py-1 text-[11px] text-white/60">
        <span>Vocabulaire pour t’aider</span>
        <span className="text-white/80">Afficher ▾</span>
      </button>
    );
  }
  return (
    <div className="mb-2 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5">
      <div className="flex items-center justify-between px-1">
        <div className="text-[11px] font-semibold text-white/70">Vocabulaire pour t’aider</div>
        <button onClick={toggle} className="rounded-md px-1.5 py-0.5 text-[11px] text-white/70">Masquer ▴</button>
      </div>
      {items.length > 0 && (
        <ul className="mt-1 flex flex-nowrap gap-2 overflow-x-auto pb-1 [-webkit-overflow-scrolling:touch] [scrollbar-width:none]">
          {items.map((it) => (
            <li key={it.term} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 py-1 pl-2 pr-1">
              <span className="leading-tight">
                <span className="block whitespace-nowrap text-sm font-semibold">{it.term}</span>
                <span className={`block whitespace-nowrap text-[11px] ${it.origin === 'consolidate' ? 'text-amber-300' : 'text-white/60'}`}>{it.translation || '—'}</span>
              </span>
              <button
                disabled={!canPlay}
                onClick={() => void speak(it.term)}
                aria-label={`Écouter ${it.term}`}
                className="h-7 w-7 shrink-0 rounded-md bg-white/10 text-xs disabled:opacity-30"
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
