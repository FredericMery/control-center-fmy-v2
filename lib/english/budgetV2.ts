// Contrôle budgétaire atomique (fonctions SQL english_*). Toutes les opérations payantes réservent AVANT l'appel externe,
// marquent le démarrage, puis régularisent. Si les fonctions SQL sont absentes (migration non exécutée), on retombe sur l'ancien comportement.
import { randomUUID } from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { EnglishApiError } from './errors';
import { isUuid } from './budgetGate';
import {
  nextRealtimeAttempt,
  planRealtimeSettlement,
  realtimeBudget,
  MIN_PAID_RESERVE_USD,
  type BudgetState,
  type ReservationRow,
} from './budgetMath';

export type CostKind = 'measured' | 'estimated';
type Json = Record<string, unknown> & { ok?: boolean; reason?: string; granted?: boolean; duplicate?: boolean };

let unavailableUntil = 0;

function isMissingFunction(error: { code?: string; message?: string }) {
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(error.message || '');
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<Json | null> {
  if (Date.now() < unavailableUntil) return null;
  const { data, error } = await getSupabaseAdminClient().rpc(fn, args);
  if (error) {
    if (isMissingFunction(error)) {
      unavailableUntil = Date.now() + 60_000;
      return null;
    }
    throw new EnglishApiError('Contrôle budgétaire indisponible.', 503, 'unavailable');
  }
  return (data || {}) as Json;
}

export async function getBudgetState(userId: string): Promise<BudgetState | null> {
  const data = await rpc('english_budget_state', { p_user: userId });
  return data ? (data as unknown as BudgetState) : null;
}

function budgetError(res: Json) {
  const state = res.budget as Partial<BudgetState> | undefined;
  const message =
    res.reason === 'program_budget'
      ? 'Budget du programme atteint. Aucune nouvelle opération payante tant que vous ne l\'avez pas augmenté dans les paramètres.'
      : `Budget quotidien atteint (${Number(state?.spent_today ?? 0).toFixed(2)} dépensés, ${Number(state?.reserved_active ?? 0).toFixed(2)} réservés / ${Number(state?.daily_budget ?? 0).toFixed(2)} USD). Ajustez-le dans les paramètres.`;
  return new EnglishApiError(message, 402, 'budget');
}

type ReserveArgs = { key: string; feature: string; model: string; amount: number; close?: number; sessionId?: string; ttlMin?: number; closeTtlMin?: number };

async function reserve(userId: string, a: ReserveArgs) {
  return rpc('english_reserve_budget', {
    p_user: userId,
    p_operation_key: a.key,
    p_feature: a.feature,
    p_model: a.model,
    p_amount: a.amount,
    p_close_amount: a.close ?? 0,
    p_session: isUuid(a.sessionId) ? a.sessionId : null,
    p_ttl_minutes: a.ttlMin ?? 10,
    p_close_ttl_minutes: a.closeTtlMin ?? 180,
  });
}
const markStarted = (userId: string, key: string) => rpc('english_mark_started', { p_user: userId, p_operation_key: key });
const release = (userId: string, key: string, providerRejected: boolean) =>
  rpc('english_release_reservation', { p_user: userId, p_operation_key: key, p_provider_rejected: providerRejected });
const settle = (userId: string, key: string, usd: number, kind: CostKind, model: string | undefined, feature: string, tokens: number) =>
  rpc('english_settle_budget', { p_user: userId, p_operation_key: key, p_actual_usd: Number(usd.toFixed(6)), p_cost_kind: kind, p_model: model ?? null, p_feature: feature, p_tokens: Math.round(tokens) });

async function sessionReservations(userId: string, sessionId: string): Promise<ReservationRow[] | null> {
  if (Date.now() < unavailableUntil) return null;
  const { data, error } = await getSupabaseAdminClient()
    .from('english_budget_reservations')
    .select('operation_key,role,status,release_reason,phase,created_at')
    .eq('user_id', userId)
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) {
    if (isMissingFunction(error) || error.code === '42P01' || error.code === 'PGRST205') {
      unavailableUntil = Date.now() + 60_000;
      return null;
    }
    throw new EnglishApiError('Contrôle budgétaire indisponible.', 503, 'unavailable');
  }
  return (data || []) as ReservationRow[];
}

// --- Opérations payantes courtes (chat, transcription, synthèse, bilan) -----------------------------------------------------------
export type PaidOptions = {
  feature: string;
  model: string;
  estimateUsd: number;
  sessionId?: string;
  // Utilise l'enveloppe de clôture de la session (bilan) plutôt qu'une nouvelle réservation : elle n'est comptée qu'une fois.
  envelope?: boolean;
  essential?: boolean;
};
export type PaidLegacy = { assert: () => Promise<void>; track: (costUsd: number, tokens: number) => Promise<void> };
export type PaidResult<T> = { value: T; costUsd: number; tokens?: number; kind?: CostKind };

export async function paid<T>(userId: string, o: PaidOptions, run: () => Promise<PaidResult<T>>, legacy: PaidLegacy): Promise<T> {
  const viaLegacy = async () => {
    await legacy.assert();
    const r = await run();
    await legacy.track(r.costUsd, r.tokens ?? 0);
    return r.value;
  };
  if (Date.now() < unavailableUntil) return viaLegacy();

  let key: string | null = null;
  if (o.envelope && o.sessionId) {
    const rows = await sessionReservations(userId, o.sessionId);
    if (rows === null) return viaLegacy();
    key = rows.find((r) => r.role === 'close' && r.status === 'active' && r.phase === 'reserved')?.operation_key ?? null;
  }
  if (!key) {
    key = `${o.feature}:${randomUUID()}`;
    const res = await reserve(userId, { key, feature: o.feature, model: o.model, amount: Math.max(o.estimateUsd, MIN_PAID_RESERVE_USD), sessionId: o.sessionId, ttlMin: 3 });
    if (res === null) return viaLegacy();
    if (!res.ok) {
      // Un bilan ne doit jamais être perdu : repli sur l'ancien mode « essentiel » (jusqu'à 3x le budget) si seul le budget quotidien bloque.
      if (o.essential && res.reason === 'daily_budget') return viaLegacy();
      throw budgetError(res);
    }
  }
  const started = await markStarted(userId, key);
  if (!started) return viaLegacy();
  if (!started.granted) throw new EnglishApiError('Opération déjà en cours.', 409, 'bad_request');

  let result: PaidResult<T>;
  try {
    result = await run();
  } catch (error) {
    // Refus explicite du fournisseur : rien n'a été consommé. Erreur réseau ambiguë : on ne libère pas (comptée à l'échéance).
    if (error instanceof EnglishApiError && error.refused) await release(userId, key, true).catch(() => undefined);
    throw error;
  }
  await settle(userId, key, result.costUsd, result.kind ?? 'estimated', o.model, o.feature, result.tokens ?? 0).catch(() => undefined);
  return result.value;
}

// --- Session vocale ----------------------------------------------------------------------------------------------------------------
type SessionLike = { id: string; target_minutes: number };

// Réserve (budget quotidien ET programme, atomique), puis marque le démarrage AVANT toute demande de jeton.
// Retourne null si le contrôle v2 n'est pas disponible (ancien mode).
export async function beginRealtime(userId: string, session: SessionLike, model: string): Promise<{ key: string } | null> {
  const rows = await sessionReservations(userId, session.id);
  if (rows === null) return null;
  const attempt = nextRealtimeAttempt(session.id, rows);
  if (!attempt.ok) {
    throw new EnglishApiError(
      attempt.reason === 'reconnect_limit' ? 'Reconnexion déjà utilisée pour cette session : terminez-la pour obtenir le bilan.' : 'Trop de tentatives de connexion pour cette session.',
      429,
      'rate_limit'
    );
  }
  const { amountUsd, closeUsd } = realtimeBudget(model, session.target_minutes);
  const res = await reserve(userId, { key: attempt.key, feature: 'realtime', model, amount: amountUsd, close: attempt.closeNeeded ? closeUsd : 0, sessionId: session.id });
  if (res === null) return null;
  if (!res.ok) throw budgetError(res);
  if (res.duplicate) throw new EnglishApiError('Une connexion vocale est déjà en cours de démarrage.', 409, 'bad_request');
  const started = await markStarted(userId, attempt.key);
  if (!started) return null;
  if (!started.granted) throw new EnglishApiError('Une connexion vocale est déjà en cours de démarrage.', 409, 'bad_request');
  return { key: attempt.key };
}

// Aucun jeton n'a quitté le serveur : la réservation peut être libérée en toute sécurité.
export async function abortRealtime(userId: string, key: string) {
  await release(userId, key, true).catch(() => undefined);
}

// Règle la session : le coût remonté (mesuré) ou estimé couvre toutes les connexions ; les suivantes sont réglées à 0. Retourne null si hors v2.
export async function settleRealtimeV2(
  userId: string,
  sessionId: string,
  model: string,
  actualUsd: number,
  tokens: number,
  kind: CostKind
): Promise<{ reserved: number; actual: number } | null> {
  const rows = await sessionReservations(userId, sessionId);
  if (!rows || !rows.some((r) => r.role === 'operation')) return null;
  const started = rows.some((r) => r.role === 'operation' && r.phase !== 'reserved');
  // Une session démarrée n'est jamais gratuite : plancher d'estimation.
  const actual = started && actualUsd <= 0 ? MIN_PAID_RESERVE_USD : actualUsd;
  const plan = planRealtimeSettlement(rows, actual);
  let reserved = 0;
  for (const step of plan) {
    const res = await settle(userId, step.key, step.usd, step.usd === 0 && plan[0].key !== step.key ? 'estimated' : kind, model, 'realtime', plan[0].key === step.key ? tokens : 0);
    reserved += Number(res?.reserved_usd ?? 0);
  }
  return { reserved, actual };
}

// Libère l'enveloppe de clôture inutilisée (session sans bilan) ; refusée par SQL si elle a été entamée.
export async function releaseCloseEnvelope(userId: string, sessionId: string) {
  const rows = await sessionReservations(userId, sessionId).catch(() => null);
  for (const r of rows || []) if (r.role === 'close' && r.status === 'active') await release(userId, r.operation_key, false).catch(() => undefined);
}
