import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { currentDayNumber, type ProgramRow } from './program';
import { deriveDifficulties } from './pedagogy';
import { adaptRemainingDays, type Signals } from './programAdapt';
import type { EnglishSettings } from './settings';

const LOOKBACK_DAYS = 7;

export async function collectSignals(userId: string, program: ProgramRow, settings: EnglishSettings, today: number, now: Date): Promise<Signals> {
  const supabase = getSupabaseAdminClient();
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const [quizzes, sessions, vocab, grammar, mistakes, pro] = await Promise.all([
    supabase.from('english_exercises').select('content').eq('user_id', userId).eq('kind', 'quiz').gte('created_at', since).limit(40),
    supabase.from('english_sessions').select('duration_sec,speaking_sec,created_at').eq('user_id', userId).eq('status', 'completed').gte('created_at', since).limit(200),
    supabase.from('english_vocabulary').select('term,mastery,streak,times_seen,times_correct,times_wrong,next_review_at').eq('user_id', userId).limit(1000),
    supabase.from('english_grammar_progress').select('topic,mastery,attempts,correct').eq('user_id', userId).limit(300),
    supabase.from('english_mistakes').select('rule,category,occurrences,corrected').eq('user_id', userId).eq('resolved', false).limit(100),
    supabase.from('english_professional_context').select('upcoming_meetings').eq('user_id', userId).maybeSingle(),
  ]);

  const done = (quizzes.data || []).map((r) => r.content as { status?: string; parentId?: string; result?: { pct: number; byCategory: Record<string, { total: number; correct: number }> } }).filter((q) => q.status === 'completed' && !q.parentId && q.result);
  const byCategory: Signals['quiz']['byCategory'] = {};
  for (const q of done) for (const [k, v] of Object.entries(q.result!.byCategory)) {
    const c = (byCategory[k] ||= { total: 0, correct: 0 });
    c.total += v.total;
    c.correct += v.correct;
  }

  const rows = sessions.data || [];
  const nowIso = now.toISOString();
  const v = vocab.data || [];
  const weakVocab = v.filter((x) => x.times_seen >= 2 && (x.mastery < 50 || x.times_wrong > x.times_correct)).sort((a, b) => b.times_wrong - a.times_wrong);
  const g = grammar.data || [];

  return {
    quiz: { count: done.length, avgPct: done.length ? Math.round(done.reduce((t, q) => t + q.result!.pct, 0) / done.length) : null, byCategory },
    sessions: {
      minutes: Math.round(rows.reduce((t, r) => t + (r.duration_sec || 0), 0) / 60),
      speakingMinutes: Math.round(rows.reduce((t, r) => t + (r.speaking_sec || 0), 0) / 60),
      activeDays: new Set(rows.map((r) => String(r.created_at).slice(0, 10))).size,
      daysElapsed: Math.max(1, Math.min(LOOKBACK_DAYS, today)),
      targetMinutesPerDay: settings.daily_goal_minutes || settings.session_minutes || 0,
    },
    vocab: {
      weak: weakVocab.slice(0, 5).map((x) => x.term),
      weakCount: weakVocab.length,
      dueCount: v.filter((x) => x.next_review_at && x.next_review_at <= nowIso).length,
      masteredCount: v.filter((x) => x.mastery >= 90 && x.streak >= 3).length,
      total: v.length,
    },
    grammar: {
      weak: g.filter((x) => x.attempts >= 2 && x.mastery < 50).sort((a, b) => a.mastery - b.mastery).slice(0, 4).map((x) => x.topic),
      mastered: g.filter((x) => x.attempts >= 4 && x.mastery >= 90).map((x) => x.topic),
    },
    difficulties: deriveDifficulties(mistakes.data || []),
    proTopics: String(pro.data?.upcoming_meetings || '').split(/[\n;]/).map((t) => t.trim().slice(0, 80)).filter(Boolean).slice(0, 5),
  };
}

type PlanRow = { id: string; day_number: number; theme: string; focus: Record<string, unknown> };
export type AdaptLog = { date: string; day: number; trend: string; difficulty: string; priorities: string[]; reasons: string[]; daysChanged: number };

// Réécrit uniquement les jours à venir (focus + adapted_notes). Les jours passés et les acquis ne sont jamais touchés ; la trame d'origine est conservée dans focus.base.
export async function adaptProgram(userId: string, program: ProgramRow, settings: EnglishSettings, now = new Date()): Promise<{ changed: number; log: AdaptLog | null }> {
  const supabase = getSupabaseAdminClient();
  const today = currentDayNumber(program, settings.timezone, now);
  if (today > program.days) return { changed: 0, log: null };
  const first = Math.max(1, today + 1);
  const { data } = await supabase.from('english_daily_plans').select('id,day_number,theme,focus').eq('user_id', userId).eq('program_id', program.id).gte('day_number', first).order('day_number');
  const plans = (data || []) as PlanRow[];
  if (!plans.length) return { changed: 0, log: null };

  const signals = await collectSignals(userId, program, settings, today, now);
  const baseOf = (p: PlanRow) => {
    if (p.focus?.base) return p.focus.base as Record<string, unknown>;
    const rest = { ...(p.focus || {}) };
    delete rest.adaptation;
    delete rest.base;
    return rest;
  };
  const result = adaptRemainingDays(plans.map((p) => ({ day: p.day_number, theme: p.theme, grammar: baseOf(p).grammar as string | undefined })), signals);

  let changed = 0;
  for (const p of plans) {
    const d = result.days.find((x) => x.day === p.day_number);
    if (!d) continue;
    const base = baseOf(p);
    const focus = { ...base, base, adaptation: d.adaptation, extra: d.adaptation.priorities[0] || base.extra };
    const { error } = await supabase.from('english_daily_plans').update({ focus, adapted_notes: d.notes }).eq('id', p.id).eq('user_id', userId);
    if (!error) changed += 1;
  }

  const log: AdaptLog = {
    date: new Date(now).toISOString().slice(0, 10), day: today, trend: result.global.trend, difficulty: result.global.difficulty,
    priorities: result.global.priorities, reasons: result.global.reasons, daysChanged: changed,
  };
  const previous = Array.isArray(program.plan?.adaptations) ? (program.plan.adaptations as AdaptLog[]) : [];
  const adaptations = [...previous.filter((a) => a.date !== log.date), log].slice(-20);
  await supabase.from('english_programs').update({ plan: { ...program.plan, adaptations } }).eq('id', program.id).eq('user_id', userId);
  return { changed, log };
}
