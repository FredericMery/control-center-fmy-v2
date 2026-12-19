import { NextRequest } from 'next/server';
import { badRequest, handle, readJson, sanitizeText } from '@/lib/english/api';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { chatJson, rateLimit } from '@/lib/english/openai';
import { buildContextSuggestionPrompt } from '@/lib/english/prompts';
import { ContextSuggestionSchema } from '@/lib/english/schemas';

export const dynamic = 'force-dynamic';

const TEXT_FIELDS = {
  job_title: 200,
  company: 200,
  sector: 300,
  products: 2000,
  clients: 2000,
  responsibilities: 2000,
  jargon: 3000,
  interlocutors: 2000,
  objectives: 2000,
  upcoming_meetings: 2000,
} as const;

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const { data } = await getSupabaseAdminClient()
      .from('english_professional_context')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    return { context: data };
  });
}

export async function PUT(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<Record<string, unknown>>(request);
    const patch: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
    for (const [field, max] of Object.entries(TEXT_FIELDS)) {
      if (body[field] !== undefined) patch[field] = sanitizeText(body[field], max);
    }
    if (Array.isArray(body.documents)) {
      patch.documents = body.documents.slice(0, 5).map((d: { name?: string; text?: string }) => ({
        name: sanitizeText(d?.name, 80),
        text: sanitizeText(d?.text, 8000),
      }));
    }
    const { data, error } = await getSupabaseAdminClient()
      .from('english_professional_context')
      .upsert(patch, { onConflict: 'user_id' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return { context: data };
  });
}

// Propose des enrichissements à partir des documents ; rien n'est enregistré sans validation de l'utilisateur.
export async function POST(request: NextRequest) {
  return handle(request, async (userId) => {
    rateLimit(userId, 'english-context-suggest', 6);
    const body = await readJson<{ text?: string }>(request);
    const text = sanitizeText(body.text, 8000);
    if (text.length < 20) badRequest('Texte trop court');
    const suggestions = await chatJson(userId, {
      service: 'context-suggest',
      messages: [{ role: 'system', content: buildContextSuggestionPrompt(text) }],
      schema: ContextSuggestionSchema,
      maxTokens: 700,
      temperature: 0.1,
    });
    return { suggestions };
  });
}
