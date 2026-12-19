import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth/serverAuth';
import { EnglishApiError, rateLimit, createSpeechSecret } from '@/lib/english/openai';
import { getSettings } from '@/lib/english/settings';
import { ENGLISH_VOICES } from '@/lib/english/config';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: 'Non authentifie' }, { status: 401 });

  try {
    rateLimit(userId, 'english-tts', 60);
    const body = (await request.json().catch(() => ({}))) as { text?: string; slow?: boolean; voice?: string };
    const text = String(body.text || '').trim();
    if (!text) return NextResponse.json({ error: 'Texte manquant' }, { status: 400 });

    const settings = await getSettings(userId);
    const voice = (ENGLISH_VOICES as readonly string[]).includes(body.voice || '') ? (body.voice as string) : settings.voice;
    return NextResponse.json(await createSpeechSecret(userId, text, voice), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof EnglishApiError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: 'Erreur synthèse vocale' }, { status: 500 });
  }
}
