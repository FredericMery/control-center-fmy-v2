'use client';

import { useState } from 'react';

export type SpeakFn = (text: string, opts?: { slow?: boolean; onPlaying?: () => void }) => Promise<void>;

// Bouton d'écoute avec retour visuel systématique : génération → lecture → terminé, ou message d'erreur explicite.
export default function ListenButton({ text, speak, slow = false, label }: { text: string; speak: SpeakFn; slow?: boolean; label?: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function play() {
    if (state === 'loading') return;
    setState('loading');
    setMessage('');
    try {
      await speak(text, { slow, onPlaying: () => setState('playing') });
      setState('idle');
    } catch (e) {
      setState('error');
      setMessage(e instanceof Error ? e.message : 'Lecture audio impossible.');
    }
  }

  const icon = state === 'loading' ? '⏳' : state === 'playing' ? '🔊' : slow ? '🐢' : '▶️';
  const status = state === 'loading' ? 'Génération…' : state === 'playing' ? 'Lecture…' : label ?? '';
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        onClick={play}
        disabled={state === 'loading'}
        aria-label={`Écouter : ${text}`}
        className={`rounded-lg px-2 py-1 text-xs transition ${state === 'playing' ? 'bg-emerald-600/50 animate-pulse' : state === 'error' ? 'bg-rose-600/40' : 'bg-white/10'} disabled:opacity-70`}
      >
        {icon} {status}
      </button>
      {state === 'error' && <span className="max-w-[16rem] text-xs text-rose-300">{message}</span>}
    </span>
  );
}
