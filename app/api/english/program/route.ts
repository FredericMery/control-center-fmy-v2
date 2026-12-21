import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { createProgram, currentDayNumber, getActiveProgram } from '@/lib/english/program';
import { adaptProgram } from '@/lib/english/programAdaptData';
import { getSettings } from '@/lib/english/settings';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const supabase = getSupabaseAdminClient();
    const program = await getActiveProgram(userId);
    if (!program) return { program: null, plans: [] };
    const settings = await getSettings(userId);
    const [{ data: plans }, { data: sessions }] = await Promise.all([
      supabase.from('english_daily_plans').select('*').eq('user_id', userId).eq('program_id', program.id).order('day_number'),
      supabase.from('english_sessions').select('day_number,status').eq('user_id', userId).eq('program_id', program.id).eq('status', 'completed'),
    ]);
    const doneByDay: Record<number, number> = {};
    for (const s of sessions || []) doneByDay[s.day_number] = (doneByDay[s.day_number] || 0) + 1;
    const adaptations = Array.isArray(program.plan?.adaptations) ? program.plan.adaptations : [];
    return { program, currentDay: currentDayNumber(program, settings.timezone), plans: plans || [], doneByDay, adaptations };
  });
}

// Programme de consolidation (30 jours) ou redémarrage ; l'ancien programme est conservé en historique.
export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ action?: 'consolidation' | 'restart' | 'adapt' }>(request);
    if (body.action === 'adapt') {
      // Recalcul manuel et gratuit (aucun appel IA) : mêmes règles que l'adaptation quotidienne.
      const active = await getActiveProgram(userId);
      if (!active) badRequest('Aucun programme actif');
      return adaptProgram(userId, active!, await getSettings(userId));
    }
    if (body.action !== 'consolidation' && body.action !== 'restart') badRequest('Action inconnue');
    const settings = await getSettings(userId);
    const { data: profile } = await getSupabaseAdminClient().from('english_profiles').select('cefr,recurring_difficulties').eq('user_id', userId).maybeSingle();
    const program = await createProgram(userId, settings, {
      kind: body.action === 'consolidation' ? 'consolidation' : 'main',
      levelStart: profile?.cefr,
      assessment: profile
        ? ({ recurringDifficulties: profile.recurring_difficulties || [], suggestedFocusDays: [] } as never)
        : null,
    });
    return { program };
  });
}
