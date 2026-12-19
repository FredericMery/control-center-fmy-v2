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

type RealtimeSpeaker = { pc: RTCPeerConnection; dc: RTCDataChannel; audio: HTMLAudioElement };

// Connexion WebRTC réutilisable vers gpt-realtime-2.1-mini, utilisée uniquement pour lire du texte à voix haute.
async function openSpeaker(token: string): Promise<RealtimeSpeaker> {
  const pc = new RTCPeerConnection();
  const audio = new Audio();
  audio.autoplay = true;
  pc.ontrack = (e) => {
    audio.srcObject = e.streams[0];
  };
  pc.addTransceiver('audio', { direction: 'recvonly' });
  const dc = pc.createDataChannel('oai-events');
  const opened = new Promise<void>((resolve, reject) => {
    dc.onopen = () => resolve();
    dc.onerror = () => reject(new Error('data-channel'));
    setTimeout(() => reject(new Error('data-channel-timeout')), 10000);
  });
  await pc.setLocalDescription(await pc.createOffer());
  const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
    method: 'POST',
    body: pc.localDescription?.sdp,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/sdp' },
  });
  if (!answer.ok) {
    pc.close();
    throw new Error('realtime-handshake');
  }
  await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
  await opened.catch((e) => {
    pc.close();
    throw e;
  });
  return { pc, dc, audio };
}

function readAloud(speaker: RealtimeSpeaker, text: string, slow: boolean, onCancel: (cancel: () => void) => void) {
  return new Promise<void>((resolve, reject) => {
    const { dc } = speaker;
    let audioStarted = false;
    const timer = setTimeout(() => finish(new Error('speech-timeout')), 60000);
    const finish = (error?: Error) => {
      clearTimeout(timer);
      dc.removeEventListener('message', onMessage);
      if (error) reject(error);
      else resolve();
    };
    const onMessage = (event: MessageEvent) => {
      let data: { type?: string; response?: { status?: string } };
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.type === 'output_audio_buffer.started') audioStarted = true;
      if (data.type === 'output_audio_buffer.stopped') finish();
      if (data.type === 'response.done') {
        const status = data.response?.status;
        if (status && status !== 'completed' && status !== 'cancelled') finish(new Error(`speech-${status}`));
        else if (!audioStarted) setTimeout(() => !audioStarted && finish(), 1500);
      }
    };
    dc.addEventListener('message', onMessage);
    onCancel(() => {
      if (dc.readyState === 'open') {
        dc.send(JSON.stringify({ type: 'response.cancel' }));
        dc.send(JSON.stringify({ type: 'output_audio_buffer.clear' }));
      }
      finish();
    });
    dc.send(
      JSON.stringify({
        type: 'response.create',
        response: {
          conversation: 'none',
          output_modalities: ['audio'],
          instructions: slow
            ? 'Read the user text aloud word for word, slowly and distinctly. Add nothing.'
            : 'Read the user text aloud word for word, at a natural pace. Add nothing.',
          input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text }] }],
        },
      })
    );
  });
}

// Lecture vocale : Realtime (gpt-realtime-2.1-mini), puis voix du navigateur en secours.
export function useSpeech(speed: number) {
  const speakerRef = useRef<RealtimeSpeaker | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    cancelRef.current?.();
    cancelRef.current = null;
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string, opts: { slow?: boolean; voice?: string } = {}) => {
      stop();
      if (!text.trim()) return;
      const fallback = () => {
        if (!browserSpeak(text, opts.slow ? Math.min(speed, 0.8) : speed, setSpeaking)) {
          throw new EnglishClientError('Synthèse vocale indisponible', 'unavailable');
        }
        return browserSpeak.last;
      };
      try {
        const res = await fetch('/api/english/tts', {
          method: 'POST',
          headers: await getAuthHeaders(true),
          body: JSON.stringify({ text, voice: opts.voice }),
        });
        if (res.status === 402 || res.status === 429) {
          const json = await res.json().catch(() => ({}));
          throw new EnglishClientError(json.error || 'Limite atteinte', json.code, res.status);
        }
        if (!res.ok) return await fallback();
        const { value } = (await res.json()) as { value: string };
        if (typeof RTCPeerConnection === 'undefined') return await fallback();
        let speaker = speakerRef.current;
        if (!speaker || speaker.pc.connectionState === 'failed' || speaker.pc.connectionState === 'closed' || speaker.dc.readyState !== 'open') {
          speaker?.pc.close();
          speaker = speakerRef.current = await openSpeaker(value);
        }
        setSpeaking(true);
        try {
          await readAloud(speaker, text, Boolean(opts.slow), (cancel) => {
            cancelRef.current = cancel;
          });
        } finally {
          cancelRef.current = null;
          setSpeaking(false);
        }
      } catch (e) {
        if (e instanceof EnglishClientError) throw e;
        speakerRef.current?.pc.close();
        speakerRef.current = null;
        return fallback();
      }
    },
    [speed, stop]
  );

  useEffect(
    () => () => {
      stop();
      speakerRef.current?.pc.close();
      speakerRef.current = null;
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
