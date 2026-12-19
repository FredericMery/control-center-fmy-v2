import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { CURRICULUM, getCurriculumDay } from './curriculum';
import { getLocalTime, programDayNumber } from './scheduler';
import type { EnglishSettings } from './settings';
import type { AssessmentResult } from './schemas';

export type ProgramRow = {
  id: string;
  user_id: string;
  kind: 'main' | 'consolidation';
  start_date: string;
  days: number;
  status: string;
  level_start: string | null;
  plan: Record<string, unknown>;
};

export type DailyPlanRow = {
  id: string;
  program_id: string;
  day_number: number;
  plan_date: string;
  theme: string;
  objectives: string[];
  focus: { grammar?: string; verbs?: string[]; scenarioIds?: string[]; extra?: string; focus?: string };
  adapted_notes: string | null;
};

export async function getActiveProgram(userId: string): Promise<ProgramRow | null> {
  const { data } = await getSupabaseAdminClient()
    .from('english_programs')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as ProgramRow) || null;
}

// Pour un programme de N jours, associe chaque jour à la trame de 15 jours (étalement proportionnel).
function curriculumIndexFor(day: number, totalDays: number, kind: 'main' | 'consolidation'): number {
  if (kind === 'consolidation') return (day - 1) % CURRICULUM.length;
  if (totalDays === CURRICULUM.length) return day - 1;
  return Math.min(CURRICULUM.length - 1, Math.floor(((day - 1) * CURRICULUM.length) / totalDays));
}

export async function createProgram(
  userId: string,
  settings: EnglishSettings,
  opts: { kind?: 'main' | 'consolidation'; assessment?: AssessmentResult | null; levelStart?: string | null }
): Promise<ProgramRow> {
  const supabase = getSupabaseAdminClient();
  const kind = opts.kind || 'main';
  const days = kind === 'consolidation' ? 30 : settings.program_days;
  const startDate = getLocalTime(new Date(), settings.timezone).date;

  await supabase.from('english_programs').update({ status: 'cancelled' }).eq('user_id', userId).eq('status', 'active');

  const extraByDay = new Map((opts.assessment?.suggestedFocusDays || []).map((d) => [d.day, d.extraFocus]));
  const difficulties = opts.assessment?.recurringDifficulties || [];

  const { data: program, error } = await supabase
    .from('english_programs')
    .insert({
      user_id: userId,
      kind,
      start_date: startDate,
      days,
      level_start: opts.levelStart ?? opts.assessment?.cefr ?? null,
      plan: { difficulties, source: opts.assessment ? 'assessment' : 'default' },
    })
    .select('*')
    .single();
  if (error || !program) throw new Error(error?.message || 'Création du programme impossible');

  const rows = Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    const base = getCurriculumDay(curriculumIndexFor(day, days, kind) + 1);
    const start = new Date(`${startDate}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() + i);
    const isLast = day === days;
    return {
      user_id: userId,
      program_id: program.id,
      day_number: day,
      plan_date: start.toISOString().slice(0, 10),
      theme: kind === 'consolidation' ? `Consolidation — ${base.theme}` : base.theme,
      objectives: isLast && kind === 'main' ? CURRICULUM[CURRICULUM.length - 1].objectives : base.objectives,
      focus: {
        grammar: base.grammar,
        verbs: base.verbs,
        scenarioIds: base.scenarioIds,
        focus: base.focus,
        extra: extraByDay.get(day) || difficulties[i % Math.max(difficulties.length, 1)] || undefined,
      },
    };
  });

  const { error: planError } = await supabase.from('english_daily_plans').insert(rows);
  if (planError) throw new Error(planError.message);

  return program as ProgramRow;
}

export async function getDailyPlan(userId: string, programId: string, dayNumber: number): Promise<DailyPlanRow | null> {
  const { data } = await getSupabaseAdminClient()
    .from('english_daily_plans')
    .select('*')
    .eq('user_id', userId)
    .eq('program_id', programId)
    .eq('day_number', dayNumber)
    .maybeSingle();
  return (data as DailyPlanRow) || null;
}

export function currentDayNumber(program: ProgramRow, timezone: string, now = new Date()): number {
  return programDayNumber(program.start_date, getLocalTime(now, timezone).date);
}
