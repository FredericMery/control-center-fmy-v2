-- English Coach : retour arrière COMPLET. Supprime uniquement les objets créés par English Coach
-- (tables english_*, fonction, planification cron, secret Vault). Aucune table existante n'est touchée.
-- ATTENTION : supprime aussi les données English Coach (vocabulaire, historique, programme).

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobname) from cron.job where jobname = 'english-coach-notifications';
  end if;
end $$;

delete from vault.secrets where name = 'english_cron_secret';

drop function if exists public.english_append_transcript(uuid, uuid, jsonb, int, int);

drop table if exists
  public.english_assessments,
  public.english_daily_reports,
  public.english_conversations,
  public.english_mistakes,
  public.english_grammar_progress,
  public.english_vocabulary,
  public.english_exercise_results,
  public.english_exercises,
  public.english_sessions,
  public.english_daily_plans,
  public.english_programs,
  public.english_notification_settings,
  public.english_professional_context,
  public.english_profiles
cascade;
