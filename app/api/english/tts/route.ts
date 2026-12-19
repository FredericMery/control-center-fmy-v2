import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth/serverAuth';
import { EnglishApiError, rateLimit, synthesizeSpeech } from '@/lib/english/openai';
import { getSettings } from '@/lib/english/settings';
import { ENGLISH_VOICES } from '@/lib/english/config';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Renvoie l'audio (WAV) de la phrase ; le client le conserve pour ne pas la refacturer à chaque écoute.
export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: 'Non authentifie' }, { status: 401 });

  try {
    rateLimit(userId, 'english-tts', 30);
    const body = (await request.json().catch(() => ({}))) as { text?: string; slow?: boolean; voice?: string };
    const text = String(body.text || '').trim();
    if (!text) return NextResponse.json({ error: 'Texte manquant' }, { status: 400 });

    const settings = await getSettings(userId);
    const voice = (ENGLISH_VOICES as readonly string[]).includes(body.voice || '') ? (body.voice as string) : settings.voice;
    const t0 = Date.now();
    const wav = await synthesizeSpeech(userId, text, voice, Boolean(body.slow));
    console.info(`[english-tts] ok ${wav.length} octets en ${Date.now() - t0} ms`);
    return new Response(new Uint8Array(wav), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'private, max-age=31536000, immutable' } });
  } catch (error) {
    console.error('[english-tts] échec', error instanceof Error ? error.message : error);
    if (error instanceof EnglishApiError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: 'Erreur synthèse vocale' }, { status: 500 });
  }
}
