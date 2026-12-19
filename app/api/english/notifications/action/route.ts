import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { verifyActionToken } from '@/lib/english/notifier';

export const dynamic = 'force-dynamic';

// Actions des boutons de notification (le service worker n'a pas de cookie : jeton signé à durée limitée).
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { token?: string; action?: string };
  const claims = body.token ? await verifyActionToken(body.token) : null;
  if (!claims) return NextResponse.json({ error: 'Jeton invalide' }, { status: 401 });

  const supabase = getSupabaseAdminClient();
  const { userId, sessionId } = claims;
  const now = Date.now();

  switch (body.action) {
    case 'snooze10':
    case 'snooze30': {
      const minutes = body.action === 'snooze10' ? 10 : 30;
      await supabase
        .from('english_sessions')
        .update({ status: 'snoozed', snoozed_until: new Date(now + minutes * 60_000).toISOString() })
        .eq('id', sessionId)
        .eq('user_id', userId)
        .in('status', ['planned', 'notified', 'snoozed']);
      break;
    }
    case 'skip':
      await supabase.from('english_sessions').update({ status: 'skipped' }).eq('id', sessionId).eq('user_id', userId).in('status', ['planned', 'notified', 'snoozed']);
      break;
    case 'pause':
      await supabase.from('english_notification_settings').update({ enabled: false }).eq('user_id', userId);
      await supabase.from('english_sessions').update({ status: 'skipped' }).eq('id', sessionId).eq('user_id', userId).in('status', ['planned', 'notified', 'snoozed']);
      break;
    default:
      return NextResponse.json({ error: 'Action inconnue' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
