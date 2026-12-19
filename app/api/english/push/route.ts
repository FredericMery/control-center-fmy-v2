import { NextRequest } from 'next/server';
import { badRequest, handle, readJson, sanitizeText } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Clé publique VAPID (publique par nature) pour l'abonnement côté navigateur.
export async function GET(request: NextRequest) {
  return handle(request, async () => ({ publicKey: process.env.VAPID_PUBLIC_KEY || null }));
}

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } }>(request);
    const sub = body.subscription;
    const endpoint = sanitizeText(sub?.endpoint, 1000);
    const p256dh = sanitizeText(sub?.keys?.p256dh, 300);
    const auth = sanitizeText(sub?.keys?.auth, 100);
    if (!endpoint.startsWith('https://') || !p256dh || !auth) badRequest('Abonnement invalide');

    const supabase = getSupabaseAdminClient();
    // Dédoublonnage : un endpoint = un appareil.
    await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
    const { error } = await supabase.from('push_subscriptions').insert({ user_id: userId, endpoint, p256dh, auth });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}

export async function DELETE(request: NextRequest) {
  return handle(request, async (userId) => {
    const endpoint = sanitizeText(request.nextUrl.searchParams.get('endpoint'), 1000);
    const query = getSupabaseAdminClient().from('push_subscriptions').delete().eq('user_id', userId);
    await (endpoint ? query.eq('endpoint', endpoint) : query);
    return { ok: true };
  });
}
