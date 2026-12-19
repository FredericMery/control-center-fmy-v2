import { NextRequest } from 'next/server';
import { badRequest, handle, readJson, sanitizeText } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { SessionKindSchema } from '@/lib/english/schemas';
import { appendMessages, endSession, loadSession, startSession } from '@/lib/english/sessions';
import { buildRealtimeInstructions } from '@/lib/english/prompts';
import { buildPedagogicalContext } from '@/lib/english/context';
import { getScenario } from '@/lib/english/curriculum';
import { getSettings } from '@/lib/english/settings';
import { createRealtimeSecret, rateLimit, trackRealtimeMinutes } from '@/lib/english/openai';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const id = request.nextUrl.searchParams.get('id');
    if (id) return { session: await loadSession(userId, id) };
    const limit = Math.min(Number(request.nextUrl.searchParams.get('limit')) || 30, 100);
    const { data } = await getSupabaseAdminClient()
      .from('english_sessions')
      .select('id,kind,title,objective,status,duration_sec,speaking_sec,ended_at,created_at,scenario_id,report')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    return { sessions: data || [] };
  });
}

const realtimeBudgetSeconds = (targetMinutes: number) => Math.min(Math.max(targetMinutes, 1) + 2, 25) * 60;

type Body = {
  action?: 'start' | 'append' | 'end' | 'skip' | 'snooze' | 'realtime-token' | 'realtime-usage';
  sessionId?: string;
  kind?: string;
  scenarioId?: string;
  topic?: string;
  objective?: string;
  minutes?: number;
  mode?: 'realtime' | 'turn';
  messages?: { role: 'user' | 'assistant'; text: string }[];
  durationSec?: number;
  speakingSec?: number;
  abandon?: boolean;
  snoozeMinutes?: number;
};

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<Body>(request);
    const supabase = getSupabaseAdminClient();

    switch (body.action) {
      case 'start': {
        const kind = body.kind ? SessionKindSchema.safeParse(body.kind) : null;
        if (body.kind && !kind?.success) badRequest('Type de session invalide');
        return startSession(userId, {
          sessionId: body.sessionId,
          kind: kind?.data,
          scenarioId: body.scenarioId,
          topic: sanitizeText(body.topic, 120) || undefined,
          objective: sanitizeText(body.objective, 300) || undefined,
          minutes: body.minutes,
          mode: body.mode,
        });
      }
      case 'append': {
        if (!body.sessionId) badRequest('sessionId requis');
        const messages = (body.messages || [])
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && sanitizeText(m.text, 1))
          .slice(0, 20)
          .map((m) => ({ role: m.role, text: sanitizeText(m.text, 2000), at: new Date().toISOString() }));
        await appendMessages(userId, body.sessionId, messages, body.speakingSec || 0, body.durationSec || 0);
        return { ok: true };
      }
      case 'end': {
        if (!body.sessionId) badRequest('sessionId requis');
        return endSession(userId, body.sessionId, body);
      }
      case 'skip':
      case 'snooze': {
        if (!body.sessionId) badRequest('sessionId requis');
        const snooze = body.action === 'snooze';
        const minutes = Math.min(Math.max(Number(body.snoozeMinutes) || 10, 5), 240);
        await supabase
          .from('english_sessions')
          .update(
            snooze
              ? { status: 'snoozed', snoozed_until: new Date(Date.now() + minutes * 60_000).toISOString() }
              : { status: 'skipped' }
          )
          .eq('id', body.sessionId)
          .eq('user_id', userId)
          .neq('status', 'completed');
        return { ok: true };
      }
      case 'realtime-token': {
        if (!body.sessionId) badRequest('sessionId requis');
        rateLimit(userId, 'english-realtime', 6);
        const session = await loadSession(userId, body.sessionId);
        const settings = await getSettings(userId);
        const ctx = await buildPedagogicalContext(userId, settings, { includeDocuments: true });
        const instructions = buildRealtimeInstructions({
          kind: session.kind,
          context: ctx.text,
          scenario: getScenario(session.scenario_id),
          targetMinutes: session.target_minutes,
          objective: session.objective,
        });
        // Le flux audio passe directement navigateur ↔ OpenAI : la durée prévue est donc facturée dès l'émission du jeton.
        const secret = await createRealtimeSecret(userId, instructions, settings.voice);
        await trackRealtimeMinutes(userId, realtimeBudgetSeconds(session.target_minutes));
        return secret;
      }
      case 'realtime-usage': {
        if (!body.sessionId) badRequest('sessionId requis');
        const session = await loadSession(userId, body.sessionId);
        const overage = Math.min(Number(body.durationSec) || 0, 3600) - realtimeBudgetSeconds(session.target_minutes);
        if (overage > 0) await trackRealtimeMinutes(userId, overage);
        return { ok: true };
      }
      default:
        badRequest('Action inconnue');
    }
  });
}
