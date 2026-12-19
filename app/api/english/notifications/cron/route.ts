import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/english/budgetGate';
import { runNotificationCron } from '@/lib/english/notifier';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  // Secret dédié : le CRON_SECRET natif de Vercel (crons existants) n'est volontairement pas accepté.
  const secret = process.env.ENGLISH_CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get('authorization') || '');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

// Appelé par Supabase Cron (pg_cron + pg_net, voir migrations/english-coach-cron.sql) : crée les sessions dues et envoie les push.
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
  // Test ciblé : ?user=<uuid> limite le cron à un utilisateur, ?dry=1 n'écrit ni n'envoie rien (également acceptés dans le corps JSON).
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown; dry?: unknown };
  const userParam = request.nextUrl.searchParams.get('user') || (typeof body.userId === 'string' ? body.userId : '');
  if (userParam && !isUuid(userParam)) {
    return NextResponse.json({ error: 'Identifiant utilisateur invalide' }, { status: 400 });
  }
  const dryRun = request.nextUrl.searchParams.get('dry') === '1' || body.dry === true;
  try {
    const summary = await runNotificationCron(new Date(), { userId: userParam || undefined, dryRun });
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur cron' }, { status: 500 });
  }
}

export const POST = GET;
