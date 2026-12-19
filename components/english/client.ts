'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthHeaders } from '@/lib/auth/clientSession';

export class EnglishClientError extends Error {
  constructor(message: string, public code?: string, public status?: number) {
    super(message);
  }
}

export async function eapi<T = Record<string, unknown>>(
  path: string,
  opts: { method?: string; body?: unknown; form?: FormData } = {}
): Promise<T> {
  const method = opts.method || (opts.body || opts.form ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(`/api/english/${path}`, {
      method,
      headers: await getAuthHeaders(!opts.form && method !== 'GET'),
      body: opts.form ? opts.form : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new EnglishClientError('Connexion impossible. Vérifiez votre réseau.', 'network');
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new EnglishClientError(json.error || `Erreur ${res.status}`, json.code, res.status);
  return json;
}

function browserSpeak(text: string, rate: number, setSpeaking: (v: boolean) => void) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  setSpeaking(true);
  browserSpeak.last = new Promise<void>((resolve) => {
    utterance.onend = () => {
      setSpeaking(false);
      resolve();
    };
    utterance.onerror = utterance.onend;
  });
  window.speechSynthesis.speak(utterance);
  return true;
}
browserSpeak.last = Promise.resolve();

// WAV muet de 0,1 s : sert à « débloquer » l'élément audio pendant le geste de l'utilisateur (exigence de Safari iOS).
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

const CACHE_DB = 'english-tts-cache';
const CACHE_MAX = 300;

const withTimeout = <T,>(promise: Promise<T>, fallback: T, ms = 1500): Promise<T> =>
  Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

function openCache(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(CACHE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('audio');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

async function cacheKey(text: string, voice: string, slow: boolean) {
  const raw = `${voice}|${slow ? 'slow' : 'normal'}|${text.trim()}`;
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return raw;
  }
}

async function cacheGet(key: string): Promise<Blob | null> {
  const db = await withTimeout(openCache(), null);
  if (!db) return null;
  return withTimeout(new Promise<Blob | null>((resolve) => {
    const req = db.transaction('audio').objectStore('audio').get(key);
    req.onsuccess = () => resolve(req.result?.blob || null);
    req.onerror = () => resolve(null);
  }), null);
}

async function cachePut(key: string, blob: Blob) {
  const db = await withTimeout(openCache(), null);
  if (!db) return;
  await withTimeout(new Promise<void>((resolve) => {
    const tx = db.transaction('audio', 'readwrite');
    const store = tx.objectStore('audio');
    store.put({ blob, at: Date.now() }, key);
    const all = store.getAll();
    all.onsuccess = () => {
      if (all.result.length <= CACHE_MAX) return;
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        const rows = all.result.map((r: { at: number }, i: number) => ({ at: r.at, key: keys.result[i] }));
        rows.sort((x: { at: number }, y: { at: number }) => x.at - y.at).slice(0, rows.length - CACHE_MAX).forEach((r: { key: IDBValidKey }) => store.delete(r.key));
      };
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  }), undefined);
}

// Lecture vocale : audio généré par OpenAI (gpt-realtime-2.1-mini, côté serveur), mis en cache sur l'appareil, puis voix du navigateur en secours.
export function useSpeech(speed: number) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const tokenRef = useRef(0);
  const [speaking, setSpeaking] = useState(false);

  const stop = useCallback(() => {
    tokenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.onended = null;
      audio.onerror = null;
    }
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string, opts: { slow?: boolean; voice?: string; onPlaying?: () => void } = {}) => {
      stop();
      const myToken = tokenRef.current;
      if (!text.trim()) return;

      // Doit s'exécuter avant tout await : on est encore dans le geste (clic) de l'utilisateur.
      if (!audioRef.current) audioRef.current = new Audio();
      const audio = audioRef.current;
      audio.src = SILENCE;
      const unlocked = audio.play().catch(() => undefined);

      const playBlob = async (blob: Blob) => {
        await unlocked;
        if (tokenRef.current !== myToken) return;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = URL.createObjectURL(blob);
        audio.src = urlRef.current;
        setSpeaking(true);
        opts.onPlaying?.();
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error('audio-playback'));
          audio.play().catch(reject);
        }).finally(() => {
          if (tokenRef.current === myToken) setSpeaking(false);
        });
      };

      const browserFallback = async (reason: string) => {
        if (!browserSpeak(text, opts.slow ? Math.min(speed, 0.8) : speed, setSpeaking)) {
          throw new EnglishClientError(`Lecture impossible (${reason}). Vérifiez que le téléphone n'est pas en mode silencieux et réessayez.`, 'unavailable');
        }
        opts.onPlaying?.();
        await browserSpeak.last;
      };

      const key = await cacheKey(text, opts.voice || 'default', Boolean(opts.slow));
      const cached = await cacheGet(key);
      try {
        if (cached) return await playBlob(cached);
        const res = await fetch('/api/english/tts', {
          method: 'POST',
          headers: await getAuthHeaders(true),
          body: JSON.stringify({ text, voice: opts.voice, slow: Boolean(opts.slow) }),
        });
        if (res.status === 402 || res.status === 429) {
          const json = await res.json().catch(() => ({}));
          throw new EnglishClientError(json.error || 'Limite atteinte', json.code, res.status);
        }
        if (!res.ok) return await browserFallback(`serveur ${res.status}`);
        const blob = await res.blob();
        void cachePut(key, blob);
        return await playBlob(blob);
      } catch (e) {
        if (e instanceof EnglishClientError) throw e;
        if (tokenRef.current !== myToken) return;
        return browserFallback(e instanceof Error && e.message === 'audio-playback' ? 'lecture audio bloquée' : 'réseau');
      }
    },
    [speed, stop]
  );

  useEffect(
    () => () => {
      stop();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [stop]
  );
  return { speak, stop, speaking };
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function minutes(sec: number): number {
  return Math.round(sec / 60);
}
