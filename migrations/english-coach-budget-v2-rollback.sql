-- Retour arrière de english-coach-budget-v2.sql.
-- Un retour APPLICATIF (Git/Vercel) ne nécessite RIEN ici : tables, colonnes et fonctions sont ignorées, les données sont conservées.
-- Ce script n'est à exécuter que pour retirer définitivement les fonctions (aucune donnée supprimée) :
begin;
drop function if exists public.english_settle_budget(uuid,text,numeric,text,text,text,int);
drop function if exists public.english_release_reservation(uuid,text,boolean);
drop function if exists public.english_mark_started(uuid,text);
drop function if exists public.english_reserve_budget(uuid,text,text,text,numeric,numeric,uuid,int,int);
drop function if exists public.english_sweep_reservations(uuid);
drop function if exists public.english_budget_state(uuid);
commit;
-- Suppression des données et colonnes (OPTIONNEL, PERTE DES DONNÉES ENREGISTRÉES — sauvegarder d'abord) :
-- drop table if exists public.english_billing_reconciliation;
-- drop table if exists public.english_budget_reservations;
-- drop index if exists public.ai_usage_logs_user_operation_uidx;
-- alter table public.ai_usage_logs drop constraint if exists ai_usage_logs_cost_kind_check;
-- alter table public.ai_usage_logs drop column if exists reservation_id, drop column if exists operation_key, drop column if exists cost_kind,
--   drop column if exists session_id, drop column if exists model, drop column if exists feature, drop column if exists module;
-- alter table public.english_notification_settings drop column if exists program_budget_usd, drop column if exists program_budget_target_usd, drop column if exists program_alert_pct, drop column if exists program_budget_enforced;
