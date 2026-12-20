import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { getBudgetState } from './budgetV2';
import { buildBudgetReport, buildDayDetail, parisDate, resolveRange, validateLimits, type RangeKey, type SessionRow, type UsageRow } from './budgetStats';
import { getSettings } from './settings';

const RANGES: RangeKey[] = ['today', 'yesterday', '7d', '15d', '30d', 'program', 'custom', 'all'];

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error('Lecture des données budgétaires impossible');
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function loadUsage(userId: string): Promise<UsageRow[]> {
  const supabase = getSupabaseAdminClient();
  const base = 'created_at,cost_estimate,service,feature,model,session_id,cost_kind';
  const run = (cols: string) => fetchAll<UsageRow>((a, b) => supabase.from('ai_usage_logs').select(cols).eq('user_id', userId).like('service', 'english:%').order('created_at', { ascending: true }).range(a, b) as never);
  return run(base);
}

// Lecture seule : aucun appel IA.
export async function getBudgetCenter(userId: string, opts: { range?: string; from?: string; to?: string; day?: string }) {
  const supabase = getSupabaseAdminClient();
  const settingsRow = await getSettings(userId);
  const s = settingsRow as unknown as Record<string, unknown>;
  const [rows, sessions, state, program, billed] = await Promise.all([
    loadUsage(userId),
    fetchAll<SessionRow>((a, b) => supabase.from('english_sessions').select('id,kind,status,duration_sec,speaking_sec,created_at,title').eq('user_id', userId).order('created_at', { ascending: true }).range(a, b) as never),
    getBudgetState(userId).catch(() => null),
    supabase.from('english_programs').select('start_date,days').eq('user_id', userId).eq('status', 'active').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('english_billing_reconciliation').select('period_start,period_end,billed_usd,note').eq('user_id', userId).order('period_start', { ascending: false }).limit(10),
  ]);

  const today = parisDate(new Date());
  const prog = program.data?.start_date ? { start: String(program.data.start_date), days: Number(program.data.days) } : null;
  const key = (RANGES.includes(opts.range as RangeKey) ? opts.range : '7d') as RangeKey;
  const firstUse = rows.length ? parisDate(rows[0].created_at) : undefined;
  const range = resolveRange(key, today, prog, { from: opts.from, to: opts.to }, firstUse);

  const limits = {
    daily: Number(s.daily_budget_usd ?? 2),
    program: Number(s.program_budget_usd ?? 45),
    target: Number(s.program_budget_target_usd ?? 40),
    alertPct: Number(s.program_alert_pct ?? 80),
    enforced: Boolean(s.program_budget_enforced ?? false),
  };
  const report = buildBudgetReport({
    rows, sessions, today, range, limits, program: prog,
    reservedActive: Number(state?.reserved_active ?? 0),
    billed: (billed.data || []).map((b) => ({ ...b, billed_usd: Number(b.billed_usd) })),
  });
  const detail = opts.day && /^\d{4}-\d{2}-\d{2}$/.test(opts.day) ? buildDayDetail(opts.day, rows, sessions) : null;
  return { range: { key, ...range }, v2Available: Boolean(state), ...report, detail };
}

export async function updateBudgetLimits(userId: string, body: Record<string, unknown>) {
  const checked = validateLimits(body);
  if (!checked.ok) return { ok: false as const, error: checked.error };
  await getSettings(userId);
  const { error } = await getSupabaseAdminClient()
    .from('english_notification_settings')
    .update({ ...checked.patch, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error) return { ok: false as const, error: 'Enregistrement impossible (la migration budget v2 est-elle appliquée ?).' };
  return { ok: true as const, patch: checked.patch };
}
