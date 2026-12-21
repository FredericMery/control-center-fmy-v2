import type { ZodType } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { logAiUsage } from '@/lib/ai/client';
import { EnglishApiError, refusedError } from './errors';
import { paid } from './budgetV2';
import { estimateChatUsd, estimateSttUsd, estimateTtsUsd } from './budgetMath';
import { isUuid } from './budgetGate';
import { realtimeUsageCostUsd, type RealtimeUsage } from './billing';
import {
  DEFAULT_DAILY_BUDGET_USD,
  ENGLISH_COSTS,
  ENGLISH_MODELS,
  ENGLISH_SERVICE_PREFIX,
} from './config';

export { EnglishApiError };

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
// `essential` est conservé pour compatibilité mais ne permet plus de dépasser le plafond quotidien.
export async function assertBudget(userId: string, opts: { reserveUsd?: number; essential?: boolean } = {}): Promise<void> {
  await assertNotFlooded(userId);
  const [spent, budget] = await Promise.all([getTodaySpendUsd(userId), getBudgetUsd(userId)]);
  const limit = budget; // aucun dépassement du plafond, même en mode de repli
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
    // Bilan : utilise l'enveloppe de clôture de la session (comptée une seule fois).
    envelope?: boolean;
  }
): Promise<T> {
  let lastError = 'invalid_output';
  const model = opts.model || ENGLISH_MODELS.chat;
  const [feature, maybeSession] = opts.service.split(':');
  const sessionId = isUuid(maybeSession) ? maybeSession : undefined;
  const promptChars = opts.messages.reduce((n, m) => n + m.content.length, 0);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const json = await paid<{ choices?: { message?: { content?: string } }[]; usage?: { total_tokens?: number } }>(
      userId,
      { feature, model, estimateUsd: estimateChatUsd(promptChars, opts.maxTokens ?? 900, ENGLISH_COSTS.chatPer1kTokens), sessionId, envelope: Boolean(opts.envelope) && attempt === 0, essential: opts.essential },
      async () => {
        let response: Response;
        try {
          response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
            body: JSON.stringify({
              model,
              messages: opts.messages,
              response_format: { type: 'json_object' },
              max_tokens: opts.maxTokens ?? 900,
              temperature: opts.temperature ?? 0.6,
            }),
          });
        } catch {
          throw new EnglishApiError('Service IA injoignable (réseau).', 503, 'unavailable');
        }
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw refusedError(body?.error?.message || 'Erreur OpenAI', response.status >= 500 ? 503 : 502);
        const tokens = Number(body?.usage?.total_tokens || 0);
        return { value: body, costUsd: (tokens / 1000) * ENGLISH_COSTS.chatPer1kTokens, tokens, kind: 'estimated' };
      },
      {
        assert: () => assertBudget(userId, { essential: opts.essential }),
        track: (cost, tokens) => track(userId, opts.service, tokens, cost),
      }
    );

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
  const form = new FormData();
  form.append('model', ENGLISH_MODELS.stt);
  form.append('file', file);
  // gpt-transcribe détecte la langue seul (le champ `language` n'est pas accepté, `languages` le remplace).
  if (!ENGLISH_MODELS.stt.startsWith('gpt-transcribe')) form.append('language', language);
  if (prompt) form.append('prompt', prompt.slice(0, 400));

  // Estimation de durée à partir de la taille (webm/opus ≈ 16 kB/s) ; l'audio brut n'est jamais conservé.
  const minutes = Math.max(file.size / 16_000 / 60, 0.05);
  const cost = minutes * ENGLISH_COSTS.sttPerMinute;
  return paid<string>(
    userId,
    { feature: 'stt', model: ENGLISH_MODELS.stt, estimateUsd: estimateSttUsd(file.size, ENGLISH_COSTS.sttPerMinute) },
    async () => {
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
      if (!response.ok) throw refusedError(json?.error?.message || 'Erreur transcription', 502);
      return { value: String(json?.text || '').trim(), costUsd: cost, kind: 'estimated' };
    },
    { assert: () => assertBudget(userId), track: (c, t) => track(userId, 'stt', t, c) }
  );
}

// Synthèse vocale via l'API Realtime (gpt-realtime-2.1-mini) : l'API Speech/TTS s'arrête le 2027-01-06.
// Le serveur vérifie le budget, facture l'estimation, et délivre un jeton éphémère ; l'audio circule navigateur ↔ OpenAI.
// Synthèse vocale via l'API Realtime en WebSocket côté serveur (les modèles TTS dédiés sont arrêtés le 2027-01-06).
// Renvoie un WAV (PCM16 24 kHz) que le client met en cache : une phrase n'est facturée qu'une fois par appareil.
async function synthesizeRaw(text: string, voice: string, slow: boolean): Promise<{ wav: Buffer; cost: number }> {
  const model = ENGLISH_MODELS.tts;
  const input = text.slice(0, 600);
  const { default: WebSocket } = await import('ws');

  const result = await new Promise<{ pcm: Buffer; usage?: RealtimeUsage }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`, {
      headers: { Authorization: `Bearer ${apiKey()}` },
    });
    let done = false;
    const end = (error?: EnglishApiError, usage?: RealtimeUsage) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* déjà fermé */
      }
      if (error) reject(error);
      else resolve({ pcm: Buffer.concat(chunks), usage });
    };
    const timer = setTimeout(() => end(new EnglishApiError('Synthèse vocale trop lente.', 504, 'unavailable')), 12_000);
    ws.on('error', () => end(new EnglishApiError('Synthèse vocale injoignable.', 503, 'unavailable')));
    ws.on('close', () => end(new EnglishApiError('Synthèse vocale interrompue.', 502, 'unavailable')));
    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            type: 'realtime',
            output_modalities: ['audio'],
            instructions:
              'You are a text-to-speech engine. Read the text provided by the user aloud, word for word, in clear professional English. Never answer, translate, comment or add anything.',
            audio: { input: { turn_detection: null }, output: { voice, format: { type: 'audio/pcm', rate: 24000 }, ...(slow ? { speed: 0.8 } : {}) } },
          },
        })
      );
      ws.send(
        JSON.stringify({
          type: 'response.create',
          response: {
            conversation: 'none',
            output_modalities: ['audio'],
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: input }] }],
          },
        })
      );
    });
    ws.on('message', (raw) => {
      let ev: { type?: string; delta?: string; response?: { status?: string; usage?: RealtimeUsage }; error?: { message?: string } };
      try {
        ev = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (ev.type === 'response.output_audio.delta' && ev.delta) chunks.push(Buffer.from(ev.delta, 'base64'));
      else if (ev.type === 'error') end(refusedError(ev.error?.message || 'Erreur synthèse vocale', 502));
      else if (ev.type === 'response.done') {
        if (ev.response?.status === 'completed') end(undefined, ev.response.usage);
        else end(new EnglishApiError(`Synthèse vocale ${ev.response?.status || 'échouée'}.`, 502, 'unavailable'));
      }
    });
  });

  if (!result.pcm.length) throw new EnglishApiError('Aucun audio reçu.', 502, 'unavailable');
  const cost = result.usage ? realtimeUsageCostUsd(model, result.usage) : (input.length / 1000) * ENGLISH_COSTS.ttsPer1kChars;
  return { wav: pcm16ToWav(result.pcm, 24000), cost };
}

export async function synthesizeSpeech(userId: string, text: string, voice: string, slow = false): Promise<Buffer> {
  return paid<Buffer>(
    userId,
    { feature: 'tts', model: ENGLISH_MODELS.tts, estimateUsd: estimateTtsUsd(text.length, ENGLISH_COSTS.ttsPer1kChars) },
    async () => {
      const { wav, cost } = await synthesizeRaw(text, voice, slow);
      return { value: wav, costUsd: cost, kind: 'estimated' };
    },
    { assert: () => assertBudget(userId), track: (c, t) => track(userId, 'tts', t, c) }
  );
}

function pcm16ToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// Jeton éphémère pour une connexion WebRTC temps réel : la clé permanente reste côté serveur.
// Tours de parole : détection sémantique peu réactive (laisse réfléchir un apprenant), réduction de bruit (écho haut-parleur),
// réponses courtes (max_output_tokens) pour éviter les monologues et limiter le coût.
export async function createRealtimeSecret(userId: string, instructions: string, voice: string, model: string, reserveUsd: number, budgetAlreadyReserved = false) {
  if (!budgetAlreadyReserved) await assertBudget(userId, { reserveUsd });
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
            // Simple garde-fou : la brièveté est obtenue par les consignes (≤ 30 mots). Un plafond trop bas (220) coupait les phrases en plein milieu.
            max_output_tokens: 600,
            audio: {
              input: {
                transcription,
                noise_reduction: { type: 'near_field' },
                // Détection native OpenAI : fin de tour et réponse gérées côté serveur (eagerness basse : laisse réfléchir un débutant).
                // interrupt_response:false : un bruit ambiant ou l'écho ne coupe plus le coach ; le bouton « Interrompre » reste disponible.
                turn_detection: { type: 'semantic_vad', eagerness: 'low', create_response: true, interrupt_response: false },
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
