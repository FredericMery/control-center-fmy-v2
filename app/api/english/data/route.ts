import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Suppression des données : historique des conversations, ou tout le domaine English Coach.
export async function DELETE(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ scope?: 'history' | 'all' }>(request);
    const supabase = getSupabaseAdminClient();

    if (body.scope === 'history') {
      await supabase.from('english_conversations').delete().eq('user_id', userId);
      await supabase.from('english_sessions').update({ transcript: [] }).eq('user_id', userId);
      return { ok: true };
    }

    if (body.scope === 'all') {
      const tables = [
        'english_conversations', 'english_exercise_results', 'english_exercises', 'english_mistakes',
        'english_grammar_progress', 'english_vocabulary', 'english_daily_reports', 'english_assessments',
        'english_sessions', 'english_daily_plans', 'english_programs', 'english_professional_context',
        'english_profiles', 'english_notification_settings',
      ];
      for (const table of tables) {
        const { error } = await supabase.from(table).delete().eq('user_id', userId);
        if (error) throw new Error(`${table}: ${error.message}`);
      }
      return { ok: true };
    }
    badRequest('scope invalide');
  });
}

// Politique de conservation : purge les transcriptions plus anciennes que retention_days.
export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const supabase = getSupabaseAdminClient();
    const { data: settings } = await supabase.from('english_notification_settings').select('retention_days').eq('user_id', userId).maybeSingle();
    const days = settings?.retention_days ?? 90;
    const before = new Date(Date.now() - days * 86_400_000).toISOString();
    await supabase.from('english_conversations').delete().eq('user_id', userId).lt('created_at', before);
    await supabase.from('english_sessions').update({ transcript: [] }).eq('user_id', userId).lt('created_at', before);
    return { ok: true };
  });
}
