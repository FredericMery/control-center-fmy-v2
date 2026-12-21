import { NextRequest } from 'next/server';
import { badRequest, handle, readJson, sanitizeText } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { VOCAB_CATEGORIES } from '@/lib/english/config';
import { reviewVocabulary, termKey, upsertVocabulary } from '@/lib/english/memory';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const params = request.nextUrl.searchParams;
    let query = getSupabaseAdminClient().from('english_vocabulary').select('*').eq('user_id', userId);
    const category = params.get('category');
    if (category && (VOCAB_CATEGORIES as readonly string[]).includes(category)) query = query.eq('category', category);
    if (params.get('due') === '1') query = query.lte('next_review_at', new Date().toISOString());
    const { data, error } = await query.order('next_review_at', { ascending: true }).limit(500);
    if (error) throw new Error(error.message);
    const { data: profile } = await getSupabaseAdminClient().from('english_profiles').select('cefr').eq('user_id', userId).maybeSingle();
    return { items: data || [], cefr: (profile?.cefr as string | undefined) ?? null };
  });
}

export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ term?: string; translation?: string; example?: string; category?: string }>(request);
    const term = sanitizeText(body.term, 160);
    if (!term) badRequest('Terme requis');
    const category = (VOCAB_CATEGORIES as readonly string[]).includes(body.category || '') ? body.category! : 'expressions';
    const added = await upsertVocabulary(
      userId,
      [{ term, translation: sanitizeText(body.translation, 200), example: sanitizeText(body.example, 300), category }],
      'manual'
    );
    if (!added) badRequest('Cette expression existe déjà');
    return { ok: true };
  });
}

// Révision : enregistre le résultat et recalcule la prochaine échéance de répétition espacée.
export async function PATCH(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<{ term?: string; correct?: boolean }>(request);
    const term = sanitizeText(body.term, 160);
    if (!term || typeof body.correct !== 'boolean') badRequest('Paramètres invalides');
    const item = await reviewVocabulary(userId, term, body.correct);
    if (!item) badRequest('Expression introuvable');
    return { item };
  });
}

export async function DELETE(request: NextRequest) {
  return handle(request, async (userId) => {
    const term = sanitizeText(request.nextUrl.searchParams.get('term'), 160);
    if (!term) badRequest('Terme requis');
    await getSupabaseAdminClient().from('english_vocabulary').delete().eq('user_id', userId).eq('term_key', termKey(term));
    return { ok: true };
  });
}
