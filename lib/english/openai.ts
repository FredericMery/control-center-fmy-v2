import type { ZodType } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { logAiUsage } from '@/lib/ai/client';
import {
  DEFAULT_DAILY_BUDGET_USD,
  ENGLISH_COSTS,
  ENGLISH_MODELS,
  ENGLISH_SERVICE_PREFIX,
} from './config';

export class EnglishApiError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code: 'budget' | 'rate_limit' | 'unavailable' | 'invalid_output' | 'bad_request' | 'config' = 'unavailable'
  ) {
    super(message);
  }
}

function apiKey(): string {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new EnglishApiError('OPENAI_API_KEY manquant', 503, 'config');
  return key;
}

// Limitation de débit best-effort (par instance serverless) en complément du budget quotidien.
const buckets = new Map<string, number[]>();
export function rateLimit(userId: string, key: string, max: number, windowMs = 60_000) {
  const id = `${userId}:${key}`;
  const now = Date.now();
  const hits = (buckets.get(id) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    throw new EnglishApiError('Trop de requêtes, réessayez dans un instant.', 429, 'rate_limit');
  }
  hits.push(now);
  buckets.set(id, hits);
}

export async function getTodaySpendUsd(userId: string): Promise<number> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { data } = await getSupabaseAdminClient()
    .from('ai_usage_logs')
    .select('cost_estimate')
    .eq('user_id', userId)
    .like('service', `${ENGLISH_SERVICE_PREFIX}%`)
    .gte('created_at', since.toISOString());
  return (data || []).reduce((sum, row) => sum + Number(row.cost_estimate || 0), 0);
}

export async function getBudgetUsd(userId: string): Promise<number> {
  const { data } = await getSupabaseAdminClient()
    .from('english_notification_settings')
    .select('daily_budget_usd')
    .eq('user_id', userId)
    .maybeSingle();
  return Number(data?.daily_budget_usd ?? DEFAULT_DAILY_BUDGET_USD);
}

// Plafond persistant (Supabase) partagé entre toutes les instances serverless.
const MAX_CALLS_PER_MINUTE = 90;

async function assertNotFlooded(userId: string) {
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await getSupabaseAdminClient()
    .from('ai_usage_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .like('service', `${ENGLISH_SERVICE_PREFIX}%`)
    .gte('created_at', since);
  if ((count || 0) >= MAX_CALLS_PER_MINUTE) {
    throw new EnglishApiError('Trop de requêtes, réessayez dans un instant.', 429, 'rate_limit');
  }
}

// `reserveUsd` : budget restant minimal exigé (ex. avant une session vocale).
// `essential` : opérations peu coûteuses indispensables (bilan de session) autorisées jusqu'à 3x le budget, pour ne jamais perdre une session.
export async function assertBudget(userId: string, opts: { reserveUsd?: number; essential?: boolean } = {}): Promise<void> {
  await assertNotFlooded(userId);
  const [spent, budget] = await Promise.all([getTodaySpendUsd(userId), getBudgetUsd(userId)]);
  const limit = opts.essential ? Math.max(budget * 3, budget + 1) : budget;
  if (spent + (opts.reserveUsd || 0) > limit || spent >= limit) {
    throw new EnglishApiError(
      `Budget quotidien atteint (${spent.toFixed(2)} / ${budget.toFixed(2)} USD). Ajustez-le dans les paramètres.`,
      402,
      'budget'
    );
  }
}

async function track(userId: string, service: string, tokens: number, cost: number) {
  await logAiUsage({
    userId,
    provider: 'openai',
    service: `${ENGLISH_SERVICE_PREFIX}${service}`,
    tokensUsed: tokens,
    costEstimate: Number(cost.toFixed(6)),
  });
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export async function chatJson<T>(
  userId: string,
  opts: {
    service: string;
    messages: ChatMessage[];
    schema: ZodType<T>;
    model?: string;
    maxTokens?: number;
    temperature?: number;
    essential?: boolean;
  }
): Promise<T> {
  await assertBudget(userId, { essential: opts.essential });
  let lastError = 'invalid_output';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
        body: JSON.stringify({
          model: opts.model || ENGLISH_MODELS.chat,
          messages: opts.messages,
          response_format: { type: 'json_object' },
          max_tokens: opts.maxTokens ?? 900,
          temperature: opts.temperature ?? 0.6,
        }),
      });
    } catch {
      throw new EnglishApiError('Service IA injoignable (réseau).', 503, 'unavailable');
    }

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new EnglishApiError(json?.error?.message || 'Erreur OpenAI', response.status >= 500 ? 503 : 502, 'unavailable');
    }

    const tokens = Number(json?.usage?.total_tokens || 0);
    await track(userId, opts.service, tokens, (tokens / 1000) * ENGLISH_COSTS.chatPer1kTokens);

    try {
      const raw = JSON.parse(json?.choices?.[0]?.message?.content || '{}');
      const parsed = opts.schema.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues[0]?.message || lastError;
    } catch {
      lastError = 'JSON invalide';
    }
  }

  throw new EnglishApiError(`Réponse IA invalide (${lastError}).`, 502, 'invalid_output');
}

export async function transcribeAudio(userId: string, file: File, prompt?: string, language = 'en') {
  await assertBudget(userId);
  const form = new FormData();
  form.append('model', ENGLISH_MODELS.stt);
  form.append('file', file);
  // gpt-transcribe détecte la langue seul (le champ `language` n'est pas accepté, `languages` le remplace).
  if (!ENGLISH_MODELS.stt.startsWith('gpt-transcribe')) form.append('language', language);
  if (prompt) form.append('prompt', prompt.slice(0, 400));

  let response: Response;
  try {
    response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey()}` },
      body: form,
    });
  } catch {
    throw new EnglishApiError('Transcription injoignable (réseau).', 503, 'unavailable');
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new EnglishApiError(json?.error?.message || 'Erreur transcription', 502, 'unavailable');

  // Estimation de durée à partir de la taille (webm/opus ≈ 16 kB/s) ; l'audio brut n'est jamais conservé.
  const minutes = Math.max(file.size / 16_000 / 60, 0.05);
  await track(userId, 'stt', 0, minutes * ENGLISH_COSTS.sttPerMinute);
  return String(json?.text || '').trim();
}

// Synthèse vocale via l'API Realtime (gpt-realtime-2.1-mini) : l'API Speech/TTS s'arrête le 2027-01-06.
// Le serveur vérifie le budget, facture l'estimation, et délivre un jeton éphémère ; l'audio circule navigateur ↔ OpenAI.
export async function createSpeechSecret(userId: string, text: string, voice: string) {
  await assertBudget(userId);
  const chars = Math.min(text.length, 2000);
  let response: Response;
  try {
    response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: 120 },
        session: {
          type: 'realtime',
          model: ENGLISH_MODELS.tts,
          instructions:
            'You are a text-to-speech engine. Read the text provided by the user aloud, word for word, in clear professional English. Never answer, translate, comment or add anything.',
          audio: { input: { turn_detection: null }, output: { voice } },
        },
      }),
    });
  } catch {
    throw new EnglishApiError('Synthèse vocale injoignable (réseau).', 503, 'unavailable');
  }
  const json = await response.json().catch(() => ({}));
  const value = json?.value || json?.client_secret?.value;
  if (!response.ok || !value) {
    throw new EnglishApiError(json?.error?.message || 'Erreur synthèse vocale', 502, 'unavailable');
  }
  await track(userId, 'tts', 0, (chars / 1000) * ENGLISH_COSTS.ttsPer1kChars);
  return { value: String(value), model: ENGLISH_MODELS.tts };
}

// Jeton éphémère pour une connexion WebRTC temps réel : la clé permanente reste côté serveur.
// Tours de parole : détection sémantique peu réactive (laisse réfléchir un apprenant), réduction de bruit (écho haut-parleur),
// réponses courtes (max_output_tokens) pour éviter les monologues et limiter le coût.
export async function createRealtimeSecret(userId: string, instructions: string, voice: string, model: string, reserveUsd: number) {
  await assertBudget(userId, { reserveUsd });
  // Modèle de transcription d'abord (gpt-transcribe), puis repli sur le modèle historique si refusé.
  const transcriptions = [
    { model: ENGLISH_MODELS.stt, ...(ENGLISH_MODELS.stt.startsWith('gpt-transcribe') ? { languages: ['en'] } : { language: 'en' }) },
    { model: 'gpt-4o-mini-transcribe', language: 'en' },
  ];
  let lastMessage = 'Temps réel indisponible';
  for (const transcription of transcriptions) {
    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
        body: JSON.stringify({
          expires_after: { anchor: 'created_at', seconds: 600 },
          session: {
            type: 'realtime',
            model,
            instructions,
            max_output_tokens: 220,
            audio: {
              input: {
                transcription,
                noise_reduction: { type: 'near_field' },
                turn_detection: { type: 'semantic_vad', eagerness: 'low', create_response: true, interrupt_response: true },
              },
              output: { voice },
            },
          },
        }),
      });
    } catch {
      throw new EnglishApiError('Temps réel injoignable (réseau).', 503, 'unavailable');
    }
    const json = await response.json().catch(() => ({}));
    const value = json?.value || json?.client_secret?.value;
    if (response.ok && value) return { value: String(value), model };
    lastMessage = json?.error?.message || lastMessage;
    if (response.status >= 500 || response.status === 401 || response.status === 403 || response.status === 429) break;
  }
  throw new EnglishApiError(lastMessage, 502, 'unavailable');
}

async function usageRowExists(userId: string, service: string): Promise<boolean> {
  const { count } = await getSupabaseAdminClient()
    .from('ai_usage_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('service', `${ENGLISH_SERVICE_PREFIX}${service}`);
  return (count || 0) > 0;
}

// Réservation budgétaire unique par session (ligne `rt-reserve:<session>`), régularisée à la clôture par `rt-settle:<session>`.
export async function reserveRealtime(userId: string, sessionId: string, usd: number) {
  if (await usageRowExists(userId, `rt-reserve:${sessionId}`)) return;
  await track(userId, `rt-reserve:${sessionId}`, 0, usd);
}

// Régularisation : remplace la réservation par la consommation réelle (ajustement positif ou négatif), une seule fois par session.
export async function settleRealtime(userId: string, sessionId: string, actualUsd: number, tokens = 0) {
  if (!(await usageRowExists(userId, `rt-reserve:${sessionId}`))) return null;
  if (await usageRowExists(userId, `rt-settle:${sessionId}`)) return null;
  const { data } = await getSupabaseAdminClient()
    .from('ai_usage_logs')
    .select('cost_estimate')
    .eq('user_id', userId)
    .eq('service', `${ENGLISH_SERVICE_PREFIX}rt-reserve:${sessionId}`)
    .limit(1);
  const reserved = Number(data?.[0]?.cost_estimate || 0);
  await track(userId, `rt-settle:${sessionId}`, tokens, actualUsd - reserved);
  return { reserved, actual: actualUsd };
}
