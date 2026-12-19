import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { chatTurn } from '@/lib/english/sessions';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ sessionId?: string; text?: string; elapsedSec?: number; speakingSec?: number }>(request);
    if (!body.sessionId) badRequest('sessionId requis');
    return chatTurn(userId, body.sessionId, body);
  });
}
