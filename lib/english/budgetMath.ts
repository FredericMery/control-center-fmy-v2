// Calculs purs du budget v2 (sans accès base ni IA) : montants de réservation, choix des tentatives, plan de règlement, calibrage.
// Réservation budgétaire v2 : taux par minute calibré sur les coûts observés (≈0,017 $/min, max 0,024) et enveloppe de clôture distincte
// (conversation → bilan). Une réservation n'est ni une consommation ni une garantie de coût maximal.
export const REALTIME_BUDGET_RATE_PER_MINUTE: Record<string, number> = {
  'gpt-realtime-2.1': 0.2,
  'gpt-realtime-2.1-mini': Number(process.env.ENGLISH_RESERVE_RATE_MINI || 0.028),
};
export const CLOSE_ENVELOPE_USD = Number(process.env.ENGLISH_CLOSE_ENVELOPE_USD || 0.03);
export const MIN_PAID_RESERVE_USD = 0.002;

const round6 = (n: number) => Number(n.toFixed(6));

// Durée réservée = durée cible + 1 minute de marge ; l'enveloppe de clôture est distincte.
export function realtimeBudget(model: string, targetMinutes: number) {
  const rate = REALTIME_BUDGET_RATE_PER_MINUTE[model] ?? REALTIME_BUDGET_RATE_PER_MINUTE['gpt-realtime-2.1'];
  return { amountUsd: round6(rate * (Math.max(targetMinutes, 1) + 1)), closeUsd: CLOSE_ENVELOPE_USD };
}

export function estimateChatUsd(promptChars: number, maxTokens: number, per1kTokens: number): number {
  const tokens = promptChars / 3.5 + maxTokens;
  return round6(Math.max((tokens / 1000) * per1kTokens, MIN_PAID_RESERVE_USD));
}
export const estimateSttUsd = (bytes: number, perMinute: number) => round6(Math.max((bytes / 16_000 / 60) * perMinute, MIN_PAID_RESERVE_USD));
export const estimateTtsUsd = (chars: number, per1kChars: number) => round6(Math.max((Math.min(chars, 600) / 1000) * per1kChars, MIN_PAID_RESERVE_USD));

export type ReservationRow = { operation_key: string; role: string; status: string; release_reason?: string | null; phase?: string };

const MAX_TOKEN_ATTEMPTS = 5;
const MAX_LIVE_CONNECTIONS = 2;

// Une nouvelle clé par tentative : une réservation libérée ou démarrée n'est jamais réutilisée (pas de second appel payant sous la même clé).
// Au plus 2 jetons réellement délivrés par session (1 reconnexion), l'enveloppe de clôture n'est créée qu'une fois.
export function nextRealtimeAttempt(sessionId: string, rows: ReservationRow[]):
  | { ok: true; key: string; closeNeeded: boolean }
  | { ok: false; reason: 'reconnect_limit' | 'too_many_attempts' } {
  const ops = rows.filter((r) => r.role === 'operation');
  const delivered = ops.filter((r) => r.release_reason !== 'provider_rejected' && r.release_reason !== 'never_started' && r.release_reason !== 'expired_never_started');
  if (ops.length >= MAX_TOKEN_ATTEMPTS) return { ok: false, reason: 'too_many_attempts' };
  if (delivered.length >= MAX_LIVE_CONNECTIONS) return { ok: false, reason: 'reconnect_limit' };
  const closeNeeded = !rows.some((r) => r.role === 'close' && (r.status === 'active' || r.status === 'settled'));
  return { ok: true, key: `rt:${sessionId}:${ops.length + 1}`, closeNeeded };
}

// Le coût remonté par le client couvre toute la session : il est imputé à la première connexion, les suivantes sont réglées à 0 (pas de double comptage).
export function planRealtimeSettlement(rows: ReservationRow[], actualUsd: number): { key: string; usd: number }[] {
  const open = rows.filter((r) => r.role === 'operation' && (r.status === 'active' || r.status === 'booked_unverified'));
  return open.map((r, i) => ({ key: r.operation_key, usd: i === 0 ? round6(actualUsd) : 0 }));
}

// Calibrage du taux de réservation : quantile 90 majoré de 15 %, borné ; seulement avec assez de mesures fiables.
export function calibrateReserveRate(ratesPerMinute: number[], opts: { min?: number; max?: number; minSamples?: number } = {}): number | null {
  const { min = 0.02, max = 0.07, minSamples = 8 } = opts;
  const v = ratesPerMinute.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (v.length < minSamples) return null;
  const pos = 0.9 * (v.length - 1);
  const lo = Math.floor(pos);
  const q90 = v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (pos - lo);
  return round6(Math.min(Math.max(q90 * 1.15, min), max));
}

export type BudgetState = {
  daily_budget: number;
  spent_today: number;
  reserved_active: number;
  remaining_daily: number;
  program_budget: number;
  program_target: number;
  program_active: boolean;
  program_enforced: boolean;
  program_spent: number;
  remaining_program: number | null;
  program_alert: boolean;
  program_projected: number | null;
};
