import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { currentDayNumber, getActiveProgram, getDailyPlan } from './program';
import { adaptProgram } from './programAdaptData';
import { buildPedagogicalContext } from './context';
import { chatJson, getBudgetUsd, getTodaySpendUsd } from './openai';
import { buildTomorrowFocus, deriveDifficulties } from './pedagogy';
import { getBudgetState } from './budgetV2';
import { buildDailyReportPrompt } from './prompts';
import { DailyReportAISchema } from './schemas';
import { computeDueSlot, getLocalTime } from './scheduler';
import { isMastered } from './srs';
import { getSettings, type EnglishSettings } from './settings';

type SessionLite = { kind: string; status: string; duration_sec: number; speaking_sec: number; ended_at: string | null; title: string };

async function sessionsForLocalDate(userId: string, settings: EnglishSettings, localDate: string): Promise<SessionLite[]> {
  const since = new Date(Date.now() - 60 * 3_600_000).toISOString();
  const { data } = await getSupabaseAdminClient()
    .from('english_sessions')
    .select('kind,status,duration_sec,speaking_sec,ended_at,title')
    .eq('user_id', userId)
    .eq('status', 'completed')
    .gte('ended_at', since);
  return ((data || []) as SessionLite[]).filter(
    (s) => s.ended_at && getLocalTime(new Date(s.ended_at), settings.timezone).date === localDate
  );
}

export function nextSessionTime(settings: EnglishSettings, now = new Date()): string | null {
  const current = computeDueSlot(settings, now);
  const currentKey = current.due ? current.slotKey : null;
  for (let minutes = 1; minutes <= 60 * 48; minutes += 5) {
    const t = new Date(now.getTime() + minutes * 60_000);
    const decision = computeDueSlot(settings, t);
    if (decision.due && decision.slotKey !== currentKey) {
      const local = getLocalTime(t, settings.timezone);
      return new Date(t.getTime() - (local.minutes - decision.slotStartMinutes) * 60_000).toISOString();
    }
  }
  return null;
}

export async function getDashboard(userId: string) {
  const supabase = getSupabaseAdminClient();
  const settings = await getSettings(userId);
  const now = new Date();
  const local = getLocalTime(now, settings.timezone);

  const [profileRes, program, todaySessions, vocabRes, grammarRes, mistakesRes, openSession, recent, spent, budget, subs, bs] =
    await Promise.all([
      supabase.from('english_profiles').select('*').eq('user_id', userId).maybeSingle(),
      getActiveProgram(userId),
      sessionsForLocalDate(userId, settings, local.date),
      supabase.from('english_vocabulary').select('mastery,streak,times_correct,next_review_at').eq('user_id', userId),
      supabase.from('english_grammar_progress').select('topic,kind,mastery').eq('user_id', userId),
      supabase.from('english_mistakes').select('rule,category,occurrences').eq('user_id', userId).eq('resolved', false).order('occurrences', { ascending: false }).limit(5),
      supabase.from('english_sessions').select('id,kind,title,objective,status,scenario_id').eq('user_id', userId).in('status', ['notified', 'in_progress', 'snoozed', 'planned']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('english_sessions').select('id,kind,title,status,duration_sec,ended_at,report').eq('user_id', userId).order('created_at', { ascending: false }).limit(8),
      getTodaySpendUsd(userId),
      getBudgetUsd(userId),
      supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      getBudgetState(userId),
    ]);

  let plan = null;
  let dayNumber: number | null = null;
  if (program) {
    dayNumber = currentDayNumber(program, settings.timezone, now);
    if (dayNumber >= 1 && dayNumber <= program.days) plan = await getDailyPlan(userId, program.id, dayNumber);
  }

  const vocab = vocabRes.data || [];
  const conj = (grammarRes.data || []).filter((g) => g.kind === 'conjugation');
  const avg = (rows: { mastery: number }[]) => (rows.length ? Math.round(rows.reduce((s, r) => s + r.mastery, 0) / rows.length) : null);
  const profile = profileRes.data;

  const learningSec = todaySessions.reduce((s, r) => s + (r.duration_sec || 0), 0);
  const speakingSec = todaySessions.reduce((s, r) => s + (r.speaking_sec || 0), 0);

  return {
    onboardingNeeded: !profile || profile.status !== 'assessed',
    profile,
    program: program && { id: program.id, kind: program.kind, days: program.days, startDate: program.start_date, day: dayNumber, completed: dayNumber !== null && dayNumber > program.days },
    plan,
    nextSessionAt: nextSessionTime(settings, now),
    pendingSession: openSession.data,
    today: {
      sessions: todaySessions.length,
      learningSec,
      speakingSec,
      goalMinutes: settings.daily_goal_minutes,
    },
    totals: {
      vocabulary: vocab.length,
      mastered: vocab.filter((v) => isMastered(v)).length,
      dueNow: vocab.filter((v) => new Date(v.next_review_at) <= now).length,
    },
    progress: {
      conjugation: avg(conj),
      comprehension: profile?.listening ?? null,
      speaking: profile?.speaking ?? null,
    },
    difficulties: [
      ...(mistakesRes.data || []).map((m) => m.rule || m.category),
      ...(grammarRes.data || []).filter((g) => g.mastery < 50).map((g) => g.topic),
    ].slice(0, 6),
    recentSessions: recent.data || [],
    cost: {
      spentUsd: Number(spent.toFixed(4)),
      budgetUsd: budget,
      reservedUsd: Number((bs?.reserved_active ?? 0).toFixed(4)),
      programSpentUsd: bs ? Number(bs.program_spent.toFixed(2)) : null,
      programTargetUsd: bs?.program_target ?? null,
      programProjectedUsd: bs?.program_projected ?? null,
      programAlert: bs?.program_alert ?? false,
    },
    notifications: { enabled: settings.enabled, subscribed: (subs.count || 0) > 0, timezone: settings.timezone },
  };
}

export async function getDailyReport(userId: string, opts: { refresh?: boolean } = {}) {
  const supabase = getSupabaseAdminClient();
  const settings = await getSettings(userId);
  const now = new Date();
  const local = getLocalTime(now, settings.timezone);

  if (!opts.refresh) {
    const { data: cached } = await supabase
      .from('english_daily_reports')
      .select('data')
      .eq('user_id', userId)
      .eq('report_date', local.date)
      .maybeSingle();
    if (cached) return { date: local.date, ...(cached.data as object), cached: true };
  }

  const sessions = await sessionsForLocalDate(userId, settings, local.date);
  const dayStartIso = new Date(now.getTime() - (local.minutes + 1) * 60_000).toISOString();
  const [newVocab, mastered, mistakes, due, weakGrammar, quizRows] = await Promise.all([
    supabase.from('english_vocabulary').select('term', { count: 'exact' }).eq('user_id', userId).gte('created_at', dayStartIso).limit(15),
    supabase.from('english_vocabulary').select('term,mastery,streak,times_correct').eq('user_id', userId),
    supabase.from('english_mistakes').select('rule,category,occurrences,corrected').eq('user_id', userId).eq('resolved', false).order('occurrences', { ascending: false }).limit(5),
    supabase.from('english_vocabulary').select('term').eq('user_id', userId).lte('next_review_at', now.toISOString()).order('mastery', { ascending: true }).limit(8),
    supabase.from('english_grammar_progress').select('topic').eq('user_id', userId).lt('mastery', 50).gte('attempts', 2).order('mastery', { ascending: true }).limit(3),
    supabase.from('english_exercises').select('content').eq('user_id', userId).eq('kind', 'quiz').gte('created_at', dayStartIso).limit(20),
  ]);
  // Résultats des quiz du jour (aucun appel IA) : ils alimentent le bilan et les priorités de demain.
  const quizResults = (quizRows.data || []).map((r) => (r.content as { status?: string; parentId?: string; result?: { score20: number } })).filter((q) => q.status === 'completed' && !q.parentId && q.result);

  const stats = {
    quizzesToday: quizResults.length,
    quizAverageScore: quizResults.length ? Number((quizResults.reduce((t, q) => t + q.result!.score20, 0) / quizResults.length).toFixed(1)) : null,
    totalLearningMinutes: Math.round(sessions.reduce((s, r) => s + r.duration_sec, 0) / 60),
    speakingMinutes: Math.round(sessions.reduce((s, r) => s + r.speaking_sec, 0) / 60),
    sessionsCompleted: sessions.length,
    newWords: (newVocab.data || []).map((v) => v.term),
    newWordsCount: newVocab.count || 0,
    masteredExpressions: (mastered.data || []).filter((v) => isMastered(v)).length,
    recurringMistakes: (mistakes.data || []).map((m) => m.rule || m.corrected),
    toReview: (due.data || []).map((d) => d.term),
  };

  let ai: ReturnType<typeof DailyReportAISchema.parse> | null = null;
  if (sessions.length > 0) {
    const ctx = await buildPedagogicalContext(userId, settings);
    ai = await chatJson(userId, {
      service: 'daily-report',
      messages: [{ role: 'system', content: buildDailyReportPrompt(JSON.stringify(stats), ctx.text) }],
      schema: DailyReportAISchema,
      maxTokens: 700,
      temperature: 0.3,
    }).catch(() => null);
  }

  // Adaptation du programme de demain à partir du bilan.
  const program = await getActiveProgram(userId);
  const today = program ? currentDayNumber(program, settings.timezone, now) : 0;
  let tomorrowFocus = ai?.tomorrowFocus || null;
  if (program && !tomorrowFocus) {
    const { data: pro } = await supabase.from('english_professional_context').select('upcoming_meetings').eq('user_id', userId).maybeSingle();
    tomorrowFocus = buildTomorrowFocus({
      difficulties: deriveDifficulties(mistakes.data || []),
      weakTopics: (weakGrammar.data || []).map((g) => g.topic),
      dueCount: (due.data || []).length,
      proTopics: String(pro?.upcoming_meetings || '').split(/[\n;]/).map((t) => t.trim()).filter(Boolean),
      daysLeft: program.days - today,
    });
  }
  let adapted = 0;
  if (program) {
    // Adaptation quotidienne du programme (code seul, sans IA) ; la consigne de demain n'est écrite directement qu'en secours.
    adapted = await adaptProgram(userId, program, settings, now).then((r) => r.changed).catch((e) => {
      console.error('[english] program adaptation failed', e instanceof Error ? e.message : e);
      return 0;
    });
  }
  if (program && tomorrowFocus && adapted === 0) {
    const tomorrow = today + 1;
    if (tomorrow <= program.days) {
      await supabase
        .from('english_daily_plans')
        .update({ adapted_notes: tomorrowFocus })
        .eq('user_id', userId)
        .eq('program_id', program.id)
        .eq('day_number', tomorrow);
    }
  }

  const data = { stats, ai };
  await supabase
    .from('english_daily_reports')
    .upsert({ user_id: userId, report_date: local.date, data }, { onConflict: 'user_id,report_date' });
  return { date: local.date, ...data, cached: false };
}
