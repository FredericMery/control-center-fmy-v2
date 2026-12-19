import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth/serverAuth';
import { EnglishApiError } from './openai';

export async function handle(
  request: NextRequest,
  fn: (userId: string) => Promise<unknown>
): Promise<NextResponse> {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: 'Non authentifie' }, { status: 401 });

  try {
    const result = await fn(userId);
    if (result instanceof NextResponse) return result;
    return NextResponse.json(result ?? { ok: true });
  } catch (error) {
    if (error instanceof EnglishApiError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    console.error('[english] unexpected error:', message);
    return NextResponse.json({ error: message, code: 'server' }, { status: 500 });
  }
}

export async function readJson<T = Record<string, unknown>>(request: NextRequest): Promise<T> {
  return (await request.json().catch(() => ({}))) as T;
}

export function badRequest(message: string): never {
  throw new EnglishApiError(message, 400, 'bad_request');
}

export function sanitizeText(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max);
}
