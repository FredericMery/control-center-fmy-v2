import { NextRequest } from 'next/server';
import { badRequest, handle } from '@/lib/english/api';
import { rateLimit, transcribeAudio } from '@/lib/english/openai';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    rateLimit(userId, 'english-stt', 40);
    const form = await request.formData().catch(() => null);
    const file = form?.get('audio');
    if (!(file instanceof File) || file.size === 0) badRequest('Audio manquant');
    if (file.size > MAX_BYTES) badRequest('Audio trop volumineux');
    const prompt = String(form?.get('prompt') || '');
    // L'audio est transmis pour transcription puis abandonné : rien n'est stocké.
    const text = await transcribeAudio(userId, file, prompt);
    return { text };
  });
}
