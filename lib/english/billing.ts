import { REALTIME_PRICING, REALTIME_RESERVE_PER_MINUTE } from './config';

export type RealtimeUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_token_details?: {
    text_tokens?: number;
    audio_tokens?: number;
    cached_tokens?: number;
    cached_tokens_details?: { text_tokens?: number; audio_tokens?: number };
  };
  output_token_details?: { text_tokens?: number; audio_tokens?: number };
};

const n = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

// Coût réel d'une réponse Realtime d'après l'objet `usage` renvoyé par OpenAI (les tokens en cache sont un sous-ensemble des tokens d'entrée).
export function realtimeUsageCostUsd(model: string, usage: RealtimeUsage): number {
  const price = REALTIME_PRICING[model] || REALTIME_PRICING['gpt-realtime-2.1'];
  const input = usage.input_token_details || {};
  const cached = input.cached_tokens_details || {};
  const audioIn = n(input.audio_tokens);
  const textIn = n(input.text_tokens);
  const cachedAudio = Math.min(n(cached.audio_tokens), audioIn);
  const cachedText = Math.min(n(cached.text_tokens), textIn);
  const out = usage.output_token_details || {};
  const million =
    (audioIn - cachedAudio) * price.audioIn +
    cachedAudio * price.audioCachedIn +
    (textIn - cachedText) * price.textIn +
    cachedText * price.textCachedIn +
    n(out.audio_tokens) * price.audioOut +
    n(out.text_tokens) * price.textOut;
  return million / 1_000_000;
}

export function sumUsageCost(model: string, usages: RealtimeUsage[]): number {
  return usages.reduce((total, usage) => total + realtimeUsageCostUsd(model, usage), 0);
}

export function realtimeReserveUsd(model: string, minutes: number): number {
  const rate = REALTIME_RESERVE_PER_MINUTE[model] ?? REALTIME_RESERVE_PER_MINUTE['gpt-realtime-2.1'];
  return Number((rate * minutes).toFixed(6));
}

// Borne haute plausible de la consommation d'une session : protège contre une valeur client aberrante.
export function realtimeMaxPlausibleUsd(model: string, durationSec: number): number {
  return realtimeReserveUsd(model, Math.max(durationSec, 30) / 60) * 3;
}

export type RealtimeBreakdown = {
  responses: number;
  audioIn: number;
  audioOut: number;
  textIn: number;
  textOut: number;
  cachedIn: number;
  costUsd: number;
};

// Détail des tokens (audio/texte/cache) cumulés sur la session, pour comparer au tableau de bord OpenAI.
export function summarizeRealtimeUsage(model: string, usages: RealtimeUsage[]): RealtimeBreakdown {
  const b: RealtimeBreakdown = { responses: usages.length, audioIn: 0, audioOut: 0, textIn: 0, textOut: 0, cachedIn: 0, costUsd: sumUsageCost(model, usages) };
  for (const u of usages) {
    b.audioIn += n(u.input_token_details?.audio_tokens);
    b.textIn += n(u.input_token_details?.text_tokens);
    b.cachedIn += n(u.input_token_details?.cached_tokens);
    b.audioOut += n(u.output_token_details?.audio_tokens);
    b.textOut += n(u.output_token_details?.text_tokens);
  }
  return b;
}
