-- English Coach — étape 1 (sélecteur intelligent). Additive, idempotente, sans suppression.
-- À exécuter par le propriétaire (Supabase > SQL Editor). Le code fonctionne aussi sans cette migration.

begin;

alter table public.english_sessions
  add column if not exists selection_reason jsonb;

alter table public.english_notification_settings
  add column if not exists practice_mix jsonb not null default '{"speaking":50,"listening":30,"writing":10,"grammar":10}'::jsonb;

commit;

-- Vérification (doit renvoyer 2 lignes) :
-- select table_name, column_name, data_type from information_schema.columns
--  where table_schema='public' and column_name in ('selection_reason','practice_mix');
-- select user_id, practice_mix from public.english_notification_settings;

-- Retour arrière : un retour applicatif (Git/Vercel) ne nécessite RIEN ici : les colonnes sont ignorées et les données conservées.
-- Suppression des colonnes (optionnelle, perte des données enregistrées) :
-- alter table public.english_sessions drop column if exists selection_reason;
-- alter table public.english_notification_settings drop column if exists practice_mix;
