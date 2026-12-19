import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const supabase = getSupabaseAdminClient();
    const [grammar, assessments, sessions] = await Promise.all([
      supabase.from('english_grammar_progress').select('*').eq('user_id', userId).order('mastery', { ascending: true }),
      supabase.from('english_assessments').select('kind,result,created_at').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('english_sessions').select('kind,status,duration_sec,speaking_sec,ended_at').eq('user_id', userId).eq('status', 'completed').order('ended_at', { ascending: false }).limit(300),
    ]);

    const byKind: Record<string, number> = {};
    let totalSec = 0;
    let speakingSec = 0;
    for (const s of sessions.data || []) {
      byKind[s.kind] = (byKind[s.kind] || 0) + 1;
      totalSec += s.duration_sec || 0;
      speakingSec += s.speaking_sec || 0;
    }
    return {
      grammar: grammar.data || [],
      assessments: assessments.data || [],
      totals: { sessions: (sessions.data || []).length, totalSec, speakingSec, byKind },
    };
  });
}
