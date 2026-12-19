import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { ENGLISH_MODELS } from '@/lib/english/config';
import { rateLimit, synthesizeSpeech } from '@/lib/english/openai';
import { getSettings } from '@/lib/english/settings';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Check = { name: string; model: string; ok: boolean; detail: string };

async function post(path: string, body: unknown): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(`https://api.openai.com/v1/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY || ''}` },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, detail: 'Accès confirmé' };
    const json = await res.json().catch(() => ({}));
    return { ok: false, detail: `${res.status} ${json?.error?.message || ''}`.trim().slice(0, 200) };
  } catch {
    return { ok: false, detail: 'OpenAI injoignable' };
  }
}

// Vérifie l'accès aux modèles pour un coût quasi nul : jetons éphémères (gratuits) et une réponse de 5 tokens.
export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    rateLimit(userId, 'english-diagnostics', 3, 300_000);
    if (!process.env.OPENAI_API_KEY) return { checks: [{ name: 'Clé OpenAI', model: '-', ok: false, detail: 'OPENAI_API_KEY absente' }] };

    const secret = (model: string, transcription?: unknown) =>
      post('realtime/client_secrets', {
        expires_after: { anchor: 'created_at', seconds: 10 },
        session: { type: 'realtime', model, ...(transcription ? { audio: { input: { transcription } } } : {}) },
      });

    const [chat, realtime, speech, stt] = await Promise.all([
      post('chat/completions', { model: ENGLISH_MODELS.chat, max_tokens: 5, messages: [{ role: 'user', content: 'Say OK' }] }),
      secret(ENGLISH_MODELS.realtime),
      (async () => {
        try {
          const wav = await synthesizeSpeech(userId, 'Hello.', (await getSettings(userId)).voice);
          return { ok: true, detail: `Audio généré (${Math.round(wav.length / 1024)} Ko)` };
        } catch (e) {
          return { ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : 'Échec' };
        }
      })(),
      secret(ENGLISH_MODELS.realtime, { model: ENGLISH_MODELS.stt, languages: ['en'] }),
    ]);
    const checks: Check[] = [
      { name: 'Conversation et analyse', model: ENGLISH_MODELS.chat, ...chat },
      { name: 'Conversation vocale temps réel', model: ENGLISH_MODELS.realtime, ...realtime },
      { name: 'Lecture vocale (remplace TTS)', model: ENGLISH_MODELS.tts, ...speech },
      { name: 'Transcription', model: ENGLISH_MODELS.stt, ...stt },
    ];
    return { checks };
  });
}
