import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const resolved = request.nextUrl.searchParams.get('resolved') === '1';
    const { data } = await getSupabaseAdminClient()
      .from('english_mistakes')
      .select('*')
      .eq('user_id', userId)
      .eq('resolved', resolved)
      .order('created_at', { ascending: false })
      .limit(200);
    return { items: data || [] };
  });
}

export async function PATCH(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ id?: string; resolved?: boolean }>(request);
    if (!body.id || typeof body.resolved !== 'boolean') badRequest('Paramètres invalides');
    await getSupabaseAdminClient().from('english_mistakes').update({ resolved: body.resolved }).eq('id', body.id).eq('user_id', userId);
    return { ok: true };
  });
}
