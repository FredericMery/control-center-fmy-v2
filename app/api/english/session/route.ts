import { NextRequest } from 'next/server';
import { badRequest, handle, readJson, sanitizeText } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { SessionKindSchema } from '@/lib/english/schemas';
import { appendMessages, endSession, loadSession, startSession } from '@/lib/english/sessions';
import { buildRealtimeInstructions } from '@/lib/english/prompts';
import { buildPedagogicalContext } from '@/lib/english/context';
import { getScenario } from '@/lib/english/curriculum';
import { getSettings } from '@/lib/english/settings';
import { createRealtimeSecret, rateLimit, reserveRealtime } from '@/lib/english/openai';
import { abortRealtime, beginRealtime, settleRealtimeV2 } from '@/lib/english/budgetV2';
import { settleRealtime } from '@/lib/english/openai';
import { realtimeMaxPlausibleUsd, realtimeReserveUsd, summarizeRealtimeUsage, sumUsageCost, type RealtimeUsage } from '@/lib/english/billing';
import { realtimeModelForKind } from '@/lib/english/config';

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

const reserveMinutes = (targetMinutes: number) => Math.min(Math.max(targetMinutes, 1) + 1, 25);

type Body = {
  action?: 'start' | 'append' | 'end' | 'skip' | 'snooze' | 'realtime-token' | 'realtime-usage' | 'cost';
  sessionId?: string;
  kind?: string;
  scenarioId?: string;
  topic?: string;
  objective?: string;
  minutes?: number;
  mode?: 'realtime' | 'turn';
  fresh?: boolean;
  suggested?: boolean;
  modality?: string;
  messages?: { role: 'user' | 'assistant'; text: string }[];
  durationSec?: number;
  speakingSec?: number;
  abandon?: boolean;
  usages?: RealtimeUsage[];
  snoozeMinutes?: number;
  vocabHelp?: { shown?: boolean; proposed?: { term?: string; translation?: string }[] };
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
          fresh: Boolean(body.fresh),
          suggested: Boolean(body.suggested),
          modality: typeof body.modality === 'string' ? body.modality : undefined,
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
        if (session.status === 'completed' || session.status === 'skipped') badRequest('Session déjà terminée.');
        // Sécurité serveur : pas de nouvelle connexion vocale une fois la durée largement dépassée.
        const startedAt = session.started_at ? new Date(session.started_at).getTime() : Date.now();
        if (Date.now() - startedAt > (session.target_minutes + 3) * 60_000) badRequest('Durée de session dépassée : terminez la session pour obtenir le bilan.');
        const model = realtimeModelForKind(session.kind);
        const reserve = realtimeReserveUsd(model, reserveMinutes(session.target_minutes));
        const settings = await getSettings(userId);
        const ctx = await buildPedagogicalContext(userId, settings, { includeDocuments: true });
        const instructions = buildRealtimeInstructions({
          kind: session.kind,
          context: ctx.text,
          scenario: getScenario(session.scenario_id),
          targetMinutes: session.target_minutes,
          objective: session.objective,
        });
        // Le budget restant doit couvrir la réservation (une seule par session, régularisée à la clôture).
        // Budget v2 : réservation atomique (jour + programme) et marquage du démarrage avant toute demande de jeton.
        const begun = await beginRealtime(userId, session, model);
        if (!begun) {
          const secret = await createRealtimeSecret(userId, instructions, settings.voice, model, reserve);
          await reserveRealtime(userId, session.id, reserve);
          return secret;
        }
        try {
          return await createRealtimeSecret(userId, instructions, settings.voice, model, reserve, true);
        } catch (error) {
          // Aucun jeton n'a été délivré au client : la réservation peut être libérée sans risque.
          await abortRealtime(userId, begun.key);
          throw error;
        }
      }
      case 'realtime-usage': {
        if (!body.sessionId) badRequest('sessionId requis');
        const session = await loadSession(userId, body.sessionId);
        const model = realtimeModelForKind(session.kind);
        const duration = Math.min(Math.max(Number(body.durationSec) || 0, 0), 3600);
        const usages = Array.isArray(body.usages) ? body.usages.slice(0, 300) : [];
        const reported = sumUsageCost(model, usages);
        // Coût réel d'après `usage` d'OpenAI ; repli sur une estimation durée si le client n'en a rien remonté.
        const actual = usages.length
          ? Math.min(reported, realtimeMaxPlausibleUsd(model, duration))
          : realtimeReserveUsd(model, Math.min(duration, session.target_minutes * 60 + 120) / 60);
        const breakdown = summarizeRealtimeUsage(model, usages);
        const tokens = breakdown.audioIn + breakdown.audioOut + breakdown.textIn + breakdown.textOut;
        return {
          ok: true,
          model,
          durationSec: duration,
          source: usages.length ? 'usage-openai' : 'estimation-durée',
          breakdown,
          settlement:
            (await settleRealtimeV2(userId, session.id, model, actual, tokens, usages.length ? 'measured' : 'estimated')) ??
            (await settleRealtime(userId, session.id, actual, tokens)),
        };
      }
      case 'cost': {
        if (!body.sessionId) badRequest('sessionId requis');
        // Anciennes lignes (suffixe de service) + lignes v2 (colonne session_id) ; mesuré et estimé restent distincts, les réservations ne sont jamais additionnées.
        const [{ data: legacy }, { data: v2 }] = await Promise.all([
          supabase.from('ai_usage_logs').select('service,cost_estimate').eq('user_id', userId).like('service', `english:%:${body.sessionId}`),
          supabase.from('ai_usage_logs').select('feature,cost_estimate,cost_kind').eq('user_id', userId).eq('session_id', body.sessionId),
        ]);
        const sum = (prefix: string) => (legacy || []).filter((r) => r.service.startsWith(`english:${prefix}`)).reduce((t, r) => t + Number(r.cost_estimate || 0), 0);
        const sumV2 = (features: string[], kind?: string) =>
          (v2 || []).filter((r) => features.includes(String(r.feature)) && (!kind || r.cost_kind === kind)).reduce((t, r) => t + Number(r.cost_estimate || 0), 0);
        const conversation = sum('rt-reserve') + sum('rt-settle') + sum('chat') + sumV2(['realtime', 'chat']);
        const report = sum('report') + sum('assessment') + sumV2(['report', 'assessment', 'close']);
        return {
          conversationUsd: conversation,
          reportUsd: report,
          totalUsd: conversation + report,
          measuredUsd: sumV2(['realtime', 'chat', 'report', 'assessment', 'close'], 'measured'),
          estimatedUsd: sumV2(['realtime', 'chat', 'report', 'assessment', 'close'], 'estimated'),
          settled: (legacy || []).some((r) => r.service.startsWith('english:rt-settle')) || (v2 || []).some((r) => r.feature === 'realtime'),
        };
      }
      default:
        badRequest('Action inconnue');
    }
  });
}
