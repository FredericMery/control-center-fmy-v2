-- English Coach — contrôle budgétaire atomique (étape 1 bis). ADDITIVE : aucune suppression, aucune donnée modifiée,
-- aucun plafond existant modifié. À exécuter par le propriétaire (Supabase > SQL Editor) après relecture.
--
-- Nature des coûts :
--   reserved  = table english_budget_reservations (jamais une dépense)
--   measured  = ai_usage_logs.cost_kind = 'measured'  (usage renvoyé par OpenAI)
--   estimated = ai_usage_logs.cost_kind = 'estimated' (estimation interne)
--   billed    = table english_billing_reconciliation   (facture OpenAI : sert à vérifier/corriger, JAMAIS additionnée)
-- Les anciennes lignes (cost_kind null) restent comptées comme aujourd'hui (rt-reserve + rt-settle = coût net).

begin;

-- 1) Colonnes additives sur la consommation ------------------------------------------------
alter table public.ai_usage_logs add column if not exists module text;
alter table public.ai_usage_logs add column if not exists feature text;
alter table public.ai_usage_logs add column if not exists model text;
alter table public.ai_usage_logs add column if not exists session_id uuid;
alter table public.ai_usage_logs add column if not exists cost_kind text;
alter table public.ai_usage_logs add column if not exists operation_key text;
alter table public.ai_usage_logs add column if not exists reservation_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_usage_logs_cost_kind_check') then
    alter table public.ai_usage_logs
      add constraint ai_usage_logs_cost_kind_check check (cost_kind is null or cost_kind in ('measured', 'estimated'));
  end if;
end $$;

-- Idempotence : une opération ne peut être enregistrée qu'une fois par utilisateur.
create unique index if not exists ai_usage_logs_user_operation_uidx
  on public.ai_usage_logs (user_id, operation_key) where operation_key is not null;

-- 2) Plafond global du programme (nouveaux réglages ; le plafond quotidien existant n'est PAS touché) ----
alter table public.english_notification_settings add column if not exists program_budget_usd numeric(8,2) not null default 45;
alter table public.english_notification_settings add column if not exists program_budget_target_usd numeric(8,2) not null default 40;
alter table public.english_notification_settings add column if not exists program_alert_pct int not null default 80;
-- Le plafond global n'est PAS appliqué tant que vous ne l'activez pas explicitement (false par défaut).
alter table public.english_notification_settings add column if not exists program_budget_enforced boolean not null default false;

-- 3) Réservations (jamais présentées comme une consommation) --------------------------------
create table if not exists public.english_budget_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_key text not null check (length(operation_key) between 1 and 160),
  session_id uuid,
  feature text not null,
  model text,
  role text not null default 'operation' check (role in ('operation', 'close')),
  amount_usd numeric(12,6) not null check (amount_usd >= 0),
  status text not null default 'active' check (status in ('active', 'settled', 'released', 'booked_unverified')),
  -- reserved : aucun appel externe lancé ; started : appel lancé ou jeton délivré (peut consommer) ; usage_reported : usage reçu.
  phase text not null default 'reserved' check (phase in ('reserved', 'started', 'usage_reported')),
  expires_at timestamptz not null,
  settled_usd numeric(12,6),
  release_reason text,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (user_id, operation_key)
);
create index if not exists english_budget_reservations_active_idx
  on public.english_budget_reservations (user_id, status, expires_at);

-- 4) Rapprochement avec la facture OpenAI (vérification / correction, jamais additionné aux lignes de consommation) ----
create table if not exists public.english_billing_reconciliation (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  billed_usd numeric(12,6) not null check (billed_usd >= 0),
  note text,
  created_at timestamptz not null default now()
);

-- RLS : l'utilisateur lit ses lignes ; seules les fonctions service_role écrivent.
alter table public.english_budget_reservations enable row level security;
alter table public.english_billing_reconciliation enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'english_budget_reservations' and policyname = 'english_reservations_select_own') then
    create policy english_reservations_select_own on public.english_budget_reservations for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'english_billing_reconciliation' and policyname = 'english_billing_select_own') then
    create policy english_billing_select_own on public.english_billing_reconciliation for select using (auth.uid() = user_id);
  end if;
end $$;
grant all on public.english_budget_reservations to service_role;
grant all on public.english_billing_reconciliation to service_role;

-- 5) État budgétaire (lecture seule) -------------------------------------------------------
-- Consommé = lignes anciennes (cost_kind null) + measured + estimated. Les réservations actives sont comptées à part, une seule fois.
create or replace function public.english_budget_state(p_user uuid)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_daily numeric;
  v_prog_budget numeric;
  v_target numeric;
  v_alert int;
  v_enforced boolean;
  v_day_start timestamptz := date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  v_prog record;
  v_spent_today numeric;
  v_reserved numeric;
  v_prog_spent numeric := 0;
  v_elapsed int;
  v_projected numeric;
begin
  select daily_budget_usd, program_budget_usd, program_budget_target_usd, program_alert_pct, program_budget_enforced
    into v_daily, v_prog_budget, v_target, v_alert, v_enforced
    from public.english_notification_settings where user_id = p_user;
  v_daily := coalesce(v_daily, 2);
  v_prog_budget := coalesce(v_prog_budget, 45);
  v_target := coalesce(v_target, 40);
  v_alert := coalesce(v_alert, 80);
  v_enforced := coalesce(v_enforced, false);

  select coalesce(sum(cost_estimate), 0) into v_spent_today
    from public.ai_usage_logs
    where user_id = p_user and service like 'english:%' and created_at >= v_day_start
      and (cost_kind is null or cost_kind in ('measured', 'estimated'));

  select coalesce(sum(amount_usd), 0) into v_reserved
    from public.english_budget_reservations where user_id = p_user and status = 'active';

  select id, start_date, days into v_prog
    from public.english_programs where user_id = p_user and status = 'active' order by created_at desc limit 1;

  if v_prog.id is not null then
    select coalesce(sum(cost_estimate), 0) into v_prog_spent
      from public.ai_usage_logs
      where user_id = p_user and service like 'english:%' and created_at >= (v_prog.start_date::timestamp at time zone 'Europe/Paris')
        and (cost_kind is null or cost_kind in ('measured', 'estimated'));
    v_elapsed := greatest(1, (now() at time zone 'Europe/Paris')::date - v_prog.start_date + 1);
    v_projected := round(v_prog_spent / v_elapsed * v_prog.days, 4);
  end if;

  return jsonb_build_object(
    'daily_budget', v_daily,
    'spent_today', round(v_spent_today, 6),
    'reserved_active', round(v_reserved, 6),
    'remaining_daily', round(v_daily - v_spent_today - v_reserved, 6),
    'program_budget', v_prog_budget,
    'program_target', v_target,
    'program_active', v_prog.id is not null,
    'program_enforced', v_enforced,
    'program_spent', round(v_prog_spent, 6),
    'remaining_program', case when v_prog.id is null then null else round(v_prog_budget - v_prog_spent - v_reserved, 6) end,
    'program_alert', v_prog.id is not null and v_prog_spent >= v_prog_budget * v_alert / 100.0,
    'program_projected', v_projected
  );
end;
$$;

-- 6) Régularisation automatique : ne libère JAMAIS une réservation dont l'appel a pu démarrer ----------
--  * phase 'reserved' échue  : aucun appel lancé (le serveur marque 'started' AVANT l'appel) -> libérée sans risque.
--  * phase 'started'/'usage_reported' échue sans règlement -> comptée comme consommation ESTIMÉE au montant réservé
--    (prudent, corrigeable ensuite par english_settle_budget ou par le rapprochement avec la facture).
create or replace function public.english_sweep_reservations(p_user uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r record;
  v_released int := 0;
  v_booked int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('english_budget:' || p_user::text, 0));
  for r in
    select * from public.english_budget_reservations
    where user_id = p_user and status = 'active' and expires_at < now()
    for update
  loop
    if r.phase = 'reserved' then
      update public.english_budget_reservations
        set status = 'released', release_reason = 'expired_never_started', settled_at = now(), settled_usd = 0
        where id = r.id;
      v_released := v_released + 1;
    else
      insert into public.ai_usage_logs (user_id, provider, service, tokens_used, cost_estimate, module, feature, model, session_id, cost_kind, operation_key, reservation_id, created_at)
      values (p_user, 'openai', 'english:sweep:' || r.operation_key, 0, r.amount_usd, 'english_coach', r.feature, r.model, r.session_id, 'estimated', r.operation_key || ':sweep', r.id, r.created_at)
      on conflict (user_id, operation_key) where operation_key is not null do nothing;
      update public.english_budget_reservations
        set status = 'booked_unverified', settled_usd = r.amount_usd, settled_at = now()
        where id = r.id;
      v_booked := v_booked + 1;
    end if;
  end loop;
  return jsonb_build_object('released_never_started', v_released, 'booked_unverified', v_booked);
end;
$$;

-- 7) Réservation atomique : budget quotidien ET budget global du programme, dans la même transaction ------
create or replace function public.english_reserve_budget(
  p_user uuid,
  p_operation_key text,
  p_feature text,
  p_model text,
  p_amount numeric,
  p_close_amount numeric default 0,
  p_session uuid default null,
  p_ttl_minutes int default 10,
  p_close_ttl_minutes int default 180
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_existing record;
  v_state jsonb;
  v_need numeric := coalesce(p_amount, 0) + coalesce(p_close_amount, 0);
  v_id uuid;
begin
  if p_user is null or coalesce(length(p_operation_key), 0) = 0 or p_amount is null or p_amount < 0 or coalesce(p_close_amount, 0) < 0 or v_need <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('english_budget:' || p_user::text, 0));

  -- Idempotence : même clé = même réservation, rien n'est compté deux fois.
  select * into v_existing from public.english_budget_reservations where user_id = p_user and operation_key = p_operation_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'reservation_id', v_existing.id, 'status', v_existing.status, 'budget', public.english_budget_state(p_user));
  end if;

  perform public.english_sweep_reservations(p_user);
  v_state := public.english_budget_state(p_user);

  if (v_state->>'remaining_daily')::numeric < v_need then
    return jsonb_build_object('ok', false, 'reason', 'daily_budget', 'needed', v_need, 'budget', v_state);
  end if;
  if (v_state->>'program_active')::boolean and (v_state->>'program_enforced')::boolean and (v_state->>'remaining_program')::numeric < v_need then
    return jsonb_build_object('ok', false, 'reason', 'program_budget', 'needed', v_need, 'budget', v_state);
  end if;

  insert into public.english_budget_reservations (user_id, operation_key, session_id, feature, model, role, amount_usd, expires_at)
  values (p_user, p_operation_key, p_session, p_feature, p_model, 'operation', p_amount, now() + make_interval(mins => greatest(p_ttl_minutes, 1)))
  returning id into v_id;

  -- Enveloppe de clôture : ligne distincte, comptée une seule fois.
  if coalesce(p_close_amount, 0) > 0 then
    insert into public.english_budget_reservations (user_id, operation_key, session_id, feature, model, role, amount_usd, expires_at)
    values (p_user, p_operation_key || ':close', p_session, 'close', p_model, 'close', p_close_amount, now() + make_interval(mins => greatest(p_close_ttl_minutes, 1)));
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'reservation_id', v_id, 'budget', public.english_budget_state(p_user));
end;
$$;

-- 8) Marquer le début de l'appel externe (à faire AVANT d'appeler OpenAI / délivrer le jeton) ----------------
create or replace function public.english_mark_started(p_user uuid, p_operation_key text)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare r record;
begin
  perform pg_advisory_xact_lock(hashtextextended('english_budget:' || p_user::text, 0));
  select * into r from public.english_budget_reservations where user_id = p_user and operation_key = p_operation_key for update;
  if not found then return jsonb_build_object('ok', false, 'granted', false, 'reason', 'unknown_reservation'); end if;
  if r.status <> 'active' then return jsonb_build_object('ok', false, 'granted', false, 'reason', 'not_active', 'status', r.status); end if;
  if r.expires_at < now() then return jsonb_build_object('ok', false, 'granted', false, 'reason', 'expired'); end if;
  -- Usage unique : une seule opération obtient l'autorisation ; tout autre appel (concurrent ou nouvelle tentative) est refusé.
  if r.phase <> 'reserved' then return jsonb_build_object('ok', false, 'granted', false, 'reason', 'already_started', 'phase', r.phase); end if;
  update public.english_budget_reservations set phase = 'started' where id = r.id;
  return jsonb_build_object('ok', true, 'granted', true);
end;
$$;

create or replace function public.english_release_reservation(p_user uuid, p_operation_key text, p_provider_rejected boolean default false)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare r record;
begin
  perform pg_advisory_xact_lock(hashtextextended('english_budget:' || p_user::text, 0));
  select * into r from public.english_budget_reservations where user_id = p_user and operation_key = p_operation_key for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_reservation'); end if;
  if r.status <> 'active' then return jsonb_build_object('ok', true, 'already', true, 'status', r.status); end if;
  if r.phase <> 'reserved' and not p_provider_rejected then
    return jsonb_build_object('ok', false, 'reason', 'connection_possibly_active');
  end if;
  update public.english_budget_reservations
    set status = 'released', release_reason = case when p_provider_rejected then 'provider_rejected' else 'never_started' end,
        settled_at = now(), settled_usd = 0
    where id = r.id;
  -- L'enveloppe de clôture liée n'a plus d'objet si l'opération principale n'a pas eu lieu.
  update public.english_budget_reservations
    set status = 'released', release_reason = 'parent_released', settled_at = now(), settled_usd = 0
    where user_id = p_user and operation_key = p_operation_key || ':close' and status = 'active' and phase = 'reserved';
  return jsonb_build_object('ok', true, 'released', true);
end;
$$;

-- 10) Règlement : remplace la réservation par la consommation mesurée ou estimée (idempotent) --------------
-- Un dépassement du montant réservé est enregistré tel quel (jamais masqué) et signalé dans 'overshoot_usd'.
-- Corrige aussi une réservation déjà comptée par le balayage (booked_unverified) : seule la différence est ajoutée.
create or replace function public.english_settle_budget(
  p_user uuid,
  p_operation_key text,
  p_actual_usd numeric,
  p_cost_kind text,
  p_model text default null,
  p_feature text default null,
  p_tokens int default 0
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r record;
  v_delta numeric;
begin
  if p_cost_kind not in ('measured', 'estimated') or p_actual_usd is null or p_actual_usd < 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('english_budget:' || p_user::text, 0));
  select * into r from public.english_budget_reservations where user_id = p_user and operation_key = p_operation_key for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_reservation'); end if;

  if r.status in ('settled', 'released') then
    return jsonb_build_object('ok', true, 'already', true, 'status', r.status);
  end if;

  if r.status = 'booked_unverified' then
    -- Annule l'estimation du balayage (ligne 'estimated' négative) puis enregistre la valeur réelle sous sa vraie nature :
    -- la répartition mesuré / estimé reste exacte, le total change de la seule différence.
    v_delta := p_actual_usd - coalesce(r.settled_usd, 0);
    insert into public.ai_usage_logs (user_id, provider, service, tokens_used, cost_estimate, module, feature, model, session_id, cost_kind, operation_key, reservation_id, created_at)
    values (p_user, 'openai', 'english:sweep-reversal:' || p_operation_key, 0, -coalesce(r.settled_usd, 0), 'english_coach', coalesce(p_feature, r.feature), coalesce(p_model, r.model), r.session_id, 'estimated', p_operation_key || ':sweep-reversal', r.id, r.created_at)
    on conflict (user_id, operation_key) where operation_key is not null do nothing;
    insert into public.ai_usage_logs (user_id, provider, service, tokens_used, cost_estimate, module, feature, model, session_id, cost_kind, operation_key, reservation_id, created_at)
    values (p_user, 'openai', 'english:' || coalesce(p_feature, r.feature) || ':' || p_operation_key, p_tokens, p_actual_usd, 'english_coach', coalesce(p_feature, r.feature), coalesce(p_model, r.model), r.session_id, p_cost_kind, p_operation_key || ':settle', r.id, r.created_at)
    on conflict (user_id, operation_key) where operation_key is not null do nothing;
    update public.english_budget_reservations set status = 'settled', settled_usd = p_actual_usd, phase = 'usage_reported', settled_at = now() where id = r.id;
    return jsonb_build_object('ok', true, 'corrected', true, 'delta_usd', v_delta);
  end if;

  insert into public.ai_usage_logs (user_id, provider, service, tokens_used, cost_estimate, module, feature, model, session_id, cost_kind, operation_key, reservation_id, created_at)
  values (p_user, 'openai', 'english:' || coalesce(p_feature, r.feature) || ':' || p_operation_key, p_tokens, p_actual_usd, 'english_coach', coalesce(p_feature, r.feature), coalesce(p_model, r.model), r.session_id, p_cost_kind, p_operation_key || ':settle', r.id, r.created_at)
  on conflict (user_id, operation_key) where operation_key is not null do nothing;
  update public.english_budget_reservations set status = 'settled', settled_usd = p_actual_usd, phase = 'usage_reported', settled_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'reserved_usd', r.amount_usd, 'actual_usd', p_actual_usd, 'overshoot_usd', greatest(p_actual_usd - r.amount_usd, 0));
end;
$$;

-- 11) Isolation : seules les fonctions côté serveur (service_role) sont appelables ------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'english_budget_state(uuid)',
    'english_sweep_reservations(uuid)',
    'english_reserve_budget(uuid,text,text,text,numeric,numeric,uuid,int,int)',
    'english_mark_started(uuid,text)',
    'english_release_reservation(uuid,text,boolean)',
    'english_settle_budget(uuid,text,numeric,text,text,text,int)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

commit;
