import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { pickSessionKind } from './curriculum';
import { currentDayNumber, getActiveProgram, getDailyPlan } from './program';
import { computeDistribution, normalizeMix, selectNextExercise, type Suggestion } from './selector';
import type { EnglishSettings } from './settings';

export type NextExercise = Suggestion & { scenarioId?: string; source: 'selector' | 'fallback' };

const isMissingColumn = (e?: { code?: string } | null) => e?.code === '42703' || e?.code === 'PGRST204';

// Lecture seule, sans appel IA : une poignée de requêtes légères. Toute erreur bascule sur l'ancienne rotation.
export async function suggestNextExercise(userId: string, settings: EnglishSettings, now = new Date(), fallbackIndex = 0): Promise<NextExercise> {
  const mix = normalizeMix((settings as { practice_mix?: unknown }).practice_mix);
  try {
    const supabase = getSupabaseAdminClient();
    const since = new Date(now.getTime() - 7 * 24 * 3_600_000).toISOString();
    const program = await getActiveProgram(userId);
    const day = program ? currentDayNumber(program, settings.timezone, now) : 0;
    const inProgram = Boolean(program) && day >= 1 && day <= (program?.days || 0);

    const sessionsQuery = async () => {
      const full = await supabase
        .from('english_sessions')
        .select('kind,duration_sec,selection_reason,created_at')
        .eq('user_id', userId)
        .in('status', ['completed', 'in_progress'])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(200);
      if (!isMissingColumn(full.error)) return full;
      return supabase
        .from('english_sessions')
        .select('kind,duration_sec,created_at')
        .eq('user_id', userId)
        .in('status', ['completed', 'in_progress'])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(200);
    };

    const nowIso = now.toISOString();
    const [sessions, dueVocab, masteredDue, weak, mistakes, profile, plan, finalDone] = await Promise.all([
      sessionsQuery(),
      supabase.from('english_vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', userId).lte('next_review_at', nowIso),
      supabase.from('english_vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('mastery', 80).gte('step', 3).lte('next_review_at', nowIso),
      supabase.from('english_grammar_progress').select('id', { count: 'exact', head: true }).eq('user_id', userId).lt('mastery', 60),
      supabase.from('english_mistakes').select('category').eq('user_id', userId).eq('resolved', false).order('created_at', { ascending: false }).limit(30),
      supabase.from('english_profiles').select('listening,speaking').eq('user_id', userId).maybeSingle(),
      program && inProgram ? getDailyPlan(userId, program.id, day) : Promise.resolve(null),
      program
        ? supabase.from('english_sessions').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('program_id', program.id).eq('kind', 'final_assessment').eq('status', 'completed')
        : Promise.resolve({ count: 0 }),
    ]);
    if (sessions.error) throw new Error(sessions.error.message);

    const rows = (sessions.data || []) as { kind: string; duration_sec: number | null; selection_reason?: { category?: string } | null }[];
    const openMistakes: Record<string, number> = {};
    for (const m of mistakes.data || []) openMistakes[m.category as string] = (openMistakes[m.category as string] || 0) + 1;

    const scenarioIds: string[] = plan?.focus?.scenarioIds || [];
    const todayCount = rows.filter((r) => (r as { created_at?: string }).created_at?.slice(0, 10) === nowIso.slice(0, 10)).length;
    const p = profile.data;

    const result = selectNextExercise({
      mix,
      practice7d: rows.map((r) => ({ kind: r.kind, category: r.selection_reason?.category, durationSec: r.duration_sec || 0 })),
      lastKinds: rows.map((r) => r.kind),
      dueVocabCount: dueVocab.count || 0,
      masteredDueCount: masteredDue.count || 0,
      weakGrammarCount: weak.count || 0,
      openMistakes,
      listeningGap: typeof p?.listening === 'number' && typeof p?.speaking === 'number' && p.listening < p.speaking - 10,
      scenarioAvailable: scenarioIds.length > 0,
      isFinalDay: program?.kind === 'main' && inProgram && day === program.days,
      finalDone: (finalDone.count || 0) > 0,
    });
    return {
      ...result,
      scenarioId: result.kind === 'scenario' ? scenarioIds[todayCount % Math.max(scenarioIds.length, 1)] : undefined,
      source: 'selector',
    };
  } catch (error) {
    console.error('[english] selector failed, fallback rotation:', error instanceof Error ? error.message : error);
    const kind = pickSessionKind(fallbackIndex, { dueReview: false, oralRatio: settings.oral_ratio });
    return {
      kind,
      category: 'speaking',
      phase: 'practice',
      reason: 'Suggestion standard (analyse indisponible).',
      distribution: computeDistribution(mix, []),
      source: 'fallback',
    };
  }
}
