import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { answerQuestion, createQuiz, finishQuiz, getQuiz, getQuizPrefs, listNotices, quizDashboard, saveQuizPrefs, updateNotice } from '@/lib/english/quizData';
import { MODES, type Mode } from '@/lib/english/quizEngine';

export const dynamic = 'force-dynamic';

// Toutes les requêtes sont filtrées par user_id côté données (service role + .eq('user_id')).
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  return handle(request, async (userId) => {
    const id = p.get('id');
    if (id) return { quiz: await getQuiz(userId, id) };
    return { dashboard: await quizDashboard(userId), prefs: await getQuizPrefs(userId), modes: MODES };
  });
}

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const b = await readJson<Record<string, unknown>>(request);
    const action = String(b.action || '');
    if (action === 'start') {
      const mode = (MODES as readonly string[]).includes(String(b.mode)) ? (b.mode as Mode) : 'smart';
      return { quiz: await createQuiz(userId, mode) };
    }
    if (action === 'retry') return { quiz: await createQuiz(userId, 'mistakes', String(b.quizId || '')) };
    if (action === 'answer') {
      const index = Number(b.index);
      if (!Number.isInteger(index) || index < 0) badRequest('Question invalide');
      const via = ['text', 'voice', 'choice', 'skip'].includes(String(b.via)) ? (b.via as 'text') : 'text';
      return answerQuestion(userId, String(b.quizId || ''), index, String(b.answer ?? ''), via);
    }
    if (action === 'finish') return { quiz: await finishQuiz(userId, String(b.quizId || '')) };
    if (action === 'notice') {
      // Sans identifiant, on traite la dernière notification de quiz envoyée (aujourd'hui ou hier).
      const dates = [0, 1].map((d) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10));
      const all = (await Promise.all(dates.map((d) => listNotices(userId, d)))).flat();
      const n = b.noticeId ? all.find((x) => x.id === b.noticeId) : all.filter((x) => x.status === 'sent').sort((a, c) => String(c.sentAt).localeCompare(String(a.sentAt)))[0];
      if (!n) return { ok: true, none: true };
      const status = b.status === 'snoozed' ? 'snoozed' : b.status === 'skipped' ? 'skipped' : 'started';
      await updateNotice(userId, n.id, { status, snoozeUntil: status === 'snoozed' ? new Date(Date.now() + 2 * 3600_000).toISOString() : undefined });
      return { ok: true };
    }
    return badRequest('Action inconnue');
  });
}

export async function PUT(request: NextRequest) {
  return handle(request, async (userId) => ({ prefs: await saveQuizPrefs(userId, await readJson(request)) }));
}
