import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { realtimeModelForKind, SESSION_KIND_LABELS, type SessionKind } from './config';
import { realtimeReserveUsd } from './billing';
import { getScenario } from './curriculum';
import { buildPedagogicalContext } from './context';
import { chatJson, EnglishApiError, rateLimit, settleRealtime } from './openai';
import { releaseCloseEnvelope, settleRealtimeV2 } from './budgetV2';
import { applySessionReport, reviewVocabulary, upsertVocabulary } from './memory';
import { classifyVocabUsage } from './vocabHelp';
import { computePedagogy } from './pedagogyMetrics';
import { createProgram, currentDayNumber, getActiveProgram } from './program';
import { buildAssessmentPrompt, buildReportPrompt, buildTurnSystemPrompt } from './prompts';
import {
  AssessmentResultSchema,
  ChatTurnSchema,
  SessionReportSchema,
  type AssessmentResult,
  type SessionReport,
} from './schemas';
import { categoryOf, reviewObjectiveHint, type Category } from './selector';
import { suggestNextExercise } from './selectorData';
import { getSettings } from './settings';

export type StoredMessage = {
  role: 'user' | 'assistant';
  text: string;
  at?: string;
  translationFr?: string;
  correction?: unknown;
};

export type SessionRow = {
  id: string;
  user_id: string;
  program_id: string | null;
  day_number: number | null;
  kind: SessionKind;
  title: string;
  objective: string;
  topic: string | null;
  scenario_id: string | null;
  status: string;
  mode: string | null;
  duration_sec: number;
  speaking_sec: number;
  target_minutes: number;
  transcript: StoredMessage[];
  report: SessionReport | null;
  started_at: string | null;
};

const IMMEDIATE_CORRECTION_KINDS: SessionKind[] = [
  'translation', 'conjugation', 'sentence', 'pronunciation', 'writing', 'flashcards', 'review', 'listening',
];

export async function loadSession(userId: string, sessionId: string): Promise<SessionRow> {
  const { data } = await getSupabaseAdminClient()
    .from('english_sessions')
    .select('*')
    .eq('id', sessionId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!data) throw new EnglishApiError('Session introuvable', 404, 'bad_request');
  return data as SessionRow;
}

export async function startSession(
  userId: string,
  input: {
    sessionId?: string;
    kind?: SessionKind;
    scenarioId?: string;
    topic?: string;
    objective?: string;
    minutes?: number;
    mode?: 'realtime' | 'turn';
    fresh?: boolean;
    suggested?: boolean;
    modality?: string;
  }
): Promise<{ session: SessionRow; resumed: boolean }> {
  const supabase = getSupabaseAdminClient();
  const settings = await getSettings(userId);

  if (input.sessionId) {
    const existing = await loadSession(userId, input.sessionId);
    const resumed = existing.transcript.length > 0 && existing.status !== 'completed';
    if (existing.status === 'completed') return { session: existing, resumed: false };
    const { data } = await supabase
      .from('english_sessions')
      .update({
        status: 'in_progress',
        started_at: existing.started_at || new Date().toISOString(),
        mode: input.mode || existing.mode,
      })
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select('*')
      .single();
    return { session: data as SessionRow, resumed };
  }

  const kind = input.kind || 'conversation';
  const scenario = getScenario(input.scenarioId);
  const program = await getActiveProgram(userId);
  const minutes = Math.min(Math.max(Number(input.minutes) || scenario?.defaultMinutes || settings.session_minutes, 2), 30);

  // Une session libre déjà en cours du même type est reprise plutôt que dupliquée.
  let openQuery = supabase
    .from('english_sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'in_progress')
    .eq('kind', kind)
    .is('slot_key', null)
    .gte('created_at', new Date(Date.now() - 2 * 3_600_000).toISOString());
  openQuery = scenario ? openQuery.eq('scenario_id', scenario.id) : openQuery.is('scenario_id', null);
  const { data: candidate } = await openQuery.order('created_at', { ascending: false }).limit(1).maybeSingle();
  // Une session ouverte n'est reprise que si elle est encore dans sa durée (le serveur refuse la voix au-delà de durée + 3 min) ;
  // avec fresh, ou si elle est périmée, elle est écartée (échanges conservés) et une nouvelle session démarre.
  const age = candidate?.started_at ? Date.now() - new Date(candidate.started_at).getTime() : 0;
  const expired = candidate ? age > ((input.minutes && !input.fresh ? minutes : candidate.target_minutes) + 3) * 60_000 : false;
  let open = candidate;
  if (candidate && (input.fresh || expired)) {
    await supabase.from('english_sessions').update({ status: 'skipped' }).eq('id', candidate.id).eq('user_id', userId);
    // Libère la réservation budgétaire de la session écartée : rien sans échange, sinon estimation d'après la durée enregistrée.
    const model = realtimeModelForKind(candidate.kind);
    const used = (candidate.transcript?.length || 0) > 0 ? realtimeReserveUsd(model, Math.min(candidate.duration_sec || 0, candidate.target_minutes * 60 + 120) / 60) : 0;
    await ((await settleRealtimeV2(userId, candidate.id, model, used, 0, 'estimated').catch(() => null)) ?? settleRealtime(userId, candidate.id, used).catch(() => null));
    await releaseCloseEnvelope(userId, candidate.id);
    open = null;
  }
  if (open) {
    // Une durée demandée explicitement (ex. ?minutes=2) prévaut sur celle de la session reprise.
    if (input.minutes && minutes !== open.target_minutes) {
      await supabase.from('english_sessions').update({ target_minutes: minutes }).eq('id', open.id).eq('user_id', userId);
      open.target_minutes = minutes;
    }
    return { session: open as SessionRow, resumed: (open.transcript?.length || 0) > 0 };
  }

  // Modalité d'une révision : seules les modalités réellement pratiquables sont acceptées.
  const modality = (['speaking', 'listening', 'grammar'] as string[]).includes(input.modality || '') ? (input.modality as Category) : undefined;
  let selectionReason: Record<string, unknown> = { source: 'manual', category: categoryOf(kind, modality) };
  if (input.suggested) {
    const pick = await suggestNextExercise(userId, settings);
    if (pick.kind === kind) {
      selectionReason = { source: pick.source, category: categoryOf(kind, modality || pick.reviewFocus), phase: pick.phase, reason: pick.reason };
    }
  }
  const objective =
    input.objective || scenario?.objective || '';
  const row = {
    user_id: userId,
    program_id: program?.id || null,
    day_number: program ? currentDayNumber(program, settings.timezone) : null,
    kind,
    title: scenario?.title || SESSION_KIND_LABELS[kind],
    objective: kind === 'review' && modality ? `${objective} ${reviewObjectiveHint(modality)}`.trim() : objective,
    topic: input.topic || null,
    scenario_id: scenario?.id || null,
    target_minutes: minutes,
    status: 'in_progress',
    started_at: new Date().toISOString(),
    mode: input.mode || null,
  };
  let { data, error } = await supabase.from('english_sessions').insert({ ...row, selection_reason: selectionReason }).select('*').single();
  // La migration de l'étape 1 peut ne pas être appliquée : on réessaie sans la colonne.
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    ({ data, error } = await supabase.from('english_sessions').insert(row).select('*').single());
  }
  if (error || !data) throw new EnglishApiError(error?.message || 'Création de session impossible', 500);
  return { session: data as SessionRow, resumed: false };
}

export async function appendMessages(userId: string, sessionId: string, messages: StoredMessage[], speakingSec = 0, durationSec = 0) {
  await loadSession(userId, sessionId);
  const { error } = await getSupabaseAdminClient().rpc('english_append_transcript', {
    p_session: sessionId,
    p_user: userId,
    p_messages: messages,
    p_speaking: Math.max(0, Math.round(speakingSec)),
    p_duration: Math.max(0, Math.round(durationSec)),
  });
  if (error) throw new EnglishApiError(error.message, 500);
}

export async function chatTurn(
  userId: string,
  sessionId: string,
  input: { text?: string; elapsedSec?: number; speakingSec?: number }
) {
  rateLimit(userId, 'english-chat', 40);
  const session = await loadSession(userId, sessionId);
  if (session.status === 'completed') throw new EnglishApiError('Session terminée', 409, 'bad_request');

  const settings = await getSettings(userId);
  const ctx = await buildPedagogicalContext(userId, settings, { includeDocuments: true });
  const text = (input.text || '').trim().slice(0, 2000);
  const elapsedSec = Math.max(session.duration_sec, Math.round(input.elapsedSec || 0));

  const system = buildTurnSystemPrompt({
    kind: session.kind,
    context: ctx.text,
    scenario: getScenario(session.scenario_id),
    topic: session.topic,
    objective: session.objective,
    targetMinutes: session.target_minutes,
    elapsedMinutes: elapsedSec / 60,
    explainLang: settings.explain_lang,
    strictness: settings.strictness,
    immediateCorrections: IMMEDIATE_CORRECTION_KINDS.includes(session.kind),
    difficulty: settings.difficulty,
  });

  const history = session.transcript.slice(-16).map((m) => ({ role: m.role, content: m.text }));
  const messages = [
    { role: 'system' as const, content: system },
    ...history,
    { role: 'user' as const, content: text || '(Start the session now with your first question or prompt.)' },
  ];

  const turn = await chatJson(userId, {
    service: `chat:${session.id}`,
    messages,
    schema: ChatTurnSchema,
    maxTokens: 700,
    temperature: 0.7,
  });
  if (!IMMEDIATE_CORRECTION_KINDS.includes(session.kind)) turn.correction = null;

  const now = new Date().toISOString();
  const newMessages: StoredMessage[] = [];
  if (text) newMessages.push({ role: 'user', text, at: now });
  newMessages.push({ role: 'assistant', text: turn.reply, at: now, translationFr: turn.translationFr, correction: turn.correction });
  await appendMessages(userId, sessionId, newMessages, input.speakingSec || 0, elapsedSec);

  return { turn, durationSec: elapsedSec };
}

function transcriptToText(messages: StoredMessage[]): string {
  return messages
    .slice(-60)
    .map((m) => `${m.role === 'user' ? 'USER' : 'COACH'}: ${m.text.slice(0, 500)}`)
    .join('\n')
    .slice(0, 14000);
}

const emptyReport = (kind: string, objective: string): SessionReport =>
  SessionReportSchema.parse({ sessionType: kind, objective, summaryFr: 'Session trop courte pour produire un bilan.' });

export type VocabHelpInput = { shown?: boolean; proposed?: { term?: string; translation?: string }[] };

function cleanProposed(input?: VocabHelpInput) {
  return (input?.proposed || [])
    .map((p) => ({ term: String(p?.term || '').trim().slice(0, 80), translation: String(p?.translation || '').trim().slice(0, 120) }))
    .filter((p) => p.term)
    .slice(0, 60);
}

export async function endSession(
  userId: string,
  sessionId: string,
  input: { durationSec?: number; speakingSec?: number; abandon?: boolean; vocabHelp?: VocabHelpInput }
): Promise<{ report: SessionReport; assessment?: AssessmentResult | null; comparison?: unknown }> {
  const supabase = getSupabaseAdminClient();
  const session = await loadSession(userId, sessionId);
  if (session.status === 'completed' && session.report) return { report: session.report };

  // Verrou atomique : un seul appel exécute le bilan (double clic, nouvelle tentative…).
  const staleLock = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data: claimed } = await supabase
    .from('english_sessions')
    .update({ ending_at: new Date().toISOString() })
    .eq('id', sessionId)
    .eq('user_id', userId)
    .neq('status', 'completed')
    .or(`ending_at.is.null,ending_at.lt.${staleLock}`)
    .select('id');
  if (!claimed?.length) throw new EnglishApiError('Bilan déjà en cours de génération.', 409, 'bad_request');

  try {
    return await finishSession(userId, session, input);
  } catch (error) {
    await supabase.from('english_sessions').update({ ending_at: null }).eq('id', sessionId).eq('user_id', userId);
    throw error;
  }
}

async function finishSession(
  userId: string,
  session0: SessionRow,
  input: { durationSec?: number; speakingSec?: number; abandon?: boolean; vocabHelp?: VocabHelpInput }
): Promise<{ report: SessionReport; assessment?: AssessmentResult | null; comparison?: unknown }> {
  const supabase = getSupabaseAdminClient();
  const sessionId = session0.id;
  // Le transcript peut avoir reçu des messages depuis le premier chargement.
  const session = await loadSession(userId, sessionId);
  const settings = await getSettings(userId);
  const duration = Math.max(session.duration_sec, Math.round(input.durationSec || 0));
  const speaking = Math.max(session.speaking_sec, Math.round(input.speakingSec || 0));
  const userMessages = session.transcript.filter((m) => m.role === 'user');

  let report: SessionReport;
  let assessment: AssessmentResult | null = null;
  let comparison: unknown;
  const isAssessment = session.kind === 'assessment' || session.kind === 'final_assessment';

  if (userMessages.length === 0 || input.abandon) {
    report = emptyReport(session.kind, session.objective);
  } else {
    const ctx = await buildPedagogicalContext(userId, settings);
    const text = transcriptToText(session.transcript);

    if (isAssessment) {
      const initial = session.kind === 'final_assessment' ? await getInitialAssessment(userId) : null;
      assessment = await chatJson(userId, {
        service: `assessment:${sessionId}`,
        messages: [
          { role: 'system', content: buildAssessmentPrompt(text, session.kind === 'assessment' ? 'initial' : 'final', initial ? JSON.stringify(initial) : undefined, input.vocabHelp?.shown ? cleanProposed(input.vocabHelp).map((p) => p.term).join(', ') || 'oui' : undefined) },
        ],
        schema: AssessmentResultSchema,
        essential: true,
        envelope: true,
        maxTokens: 1400,
        temperature: 0.2,
      });
      report = SessionReportSchema.parse({
        ...(assessment.report || {}),
        sessionType: session.kind,
        objective: session.objective,
        indicators: {
          listening: assessment.listening,
          speaking: assessment.speaking,
          vocabulary: assessment.vocabulary,
          conjugation: assessment.conjugation,
          grammar: assessment.grammar,
          fluency: assessment.fluency,
        },
        summaryFr: assessment.summaryFr,
      });
    } else {
      report = await chatJson(userId, {
        service: `report:${sessionId}`,
        messages: [{ role: 'system', content: buildReportPrompt({ kind: session.kind, objective: session.objective, context: ctx.text, transcript: text }) }],
        schema: SessionReportSchema,
        essential: true,
        envelope: true,
        maxTokens: 1500,
        temperature: 0.2,
      });
    }
  }

  // Mesures pédagogiques et usage du vocabulaire proposé : calcul local, sans IA.
  let usage: ReturnType<typeof classifyVocabUsage> = [];
  if (userMessages.length > 0 && !input.abandon) {
    const proposed = cleanProposed(input.vocabHelp);
    usage = classifyVocabUsage(proposed, userMessages.map((m) => m.text), report.mistakes || []);
    report = {
      ...report,
      pedagogy: {
        ...computePedagogy({ transcript: session.transcript, mistakes: report.mistakes || [], usage, helpShown: Boolean(input.vocabHelp?.shown) }),
        vocab: usage.map((u) => ({ term: u.term, translation: u.translation, used: u.used, correct: u.correct, difficulty: u.difficulty })),
      },
    };
  }

  // Persistance : la validation zod a déjà eu lieu ; on applique la mémoire pédagogique.
  if (userMessages.length > 0 && !input.abandon) {
    await applySessionReport(userId, sessionId, report);
    // Un mot seulement affiché n'est pas acquis : seuls les mots réellement utilisés alimentent la mémoire existante (révisions, flashcards, quiz).
    const touched = usage.filter((u) => u.used);
    if (touched.length) {
      await upsertVocabulary(userId, touched.map((u) => ({ term: u.term, translation: u.translation })), 'exercise');
      for (const u of touched) await reviewVocabulary(userId, u.term, u.correct);
    }
    if (assessment) comparison = await persistAssessment(userId, sessionId, session.kind, assessment, settings);
  }

  await supabase
    .from('english_sessions')
    .update({
      status: input.abandon && userMessages.length === 0 ? 'skipped' : 'completed',
      ended_at: new Date().toISOString(),
      duration_sec: duration,
      speaking_sec: speaking,
      report,
      transcript: settings.retain_conversations ? session.transcript : [],
    })
    .eq('id', sessionId)
    .eq('user_id', userId);

  if (settings.retain_conversations && userMessages.length > 0) {
    await supabase.from('english_conversations').upsert({
      user_id: userId,
      session_id: sessionId,
      scenario_id: session.scenario_id,
      messages: session.transcript,
      summary: report.summaryFr,
    }, { onConflict: 'session_id' });
  }

  // Enveloppe de clôture : consommée par le bilan, sinon libérée (jamais comptée deux fois).
  await releaseCloseEnvelope(userId, sessionId);

  return { report, assessment, comparison };
}

async function getInitialAssessment(userId: string) {
  const { data } = await getSupabaseAdminClient()
    .from('english_assessments')
    .select('result')
    .eq('user_id', userId)
    .eq('kind', 'initial')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.result as AssessmentResult | undefined;
}

async function persistAssessment(
  userId: string,
  sessionId: string,
  kind: SessionKind,
  result: AssessmentResult,
  settings: Awaited<ReturnType<typeof getSettings>>
) {
  const supabase = getSupabaseAdminClient();
  const isInitial = kind === 'assessment';
  const initial = isInitial ? null : await getInitialAssessment(userId);

  await supabase.from('english_assessments').insert({
    user_id: userId,
    kind: isInitial ? 'initial' : 'final',
    session_id: sessionId,
    result,
  });

  await supabase.from('english_profiles').upsert(
    {
      user_id: userId,
      status: 'assessed',
      cefr: result.cefr,
      listening: result.listening,
      speaking: result.speaking,
      vocabulary: result.vocabulary,
      conjugation: result.conjugation,
      grammar: result.grammar,
      fluency: result.fluency,
      recurring_difficulties: result.recurringDifficulties,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );

  if (isInitial) {
    await createProgram(userId, settings, { assessment: result, levelStart: result.cefr });
    return null;
  }
  return initial ? { initial, final: result } : null;
}
