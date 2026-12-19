-- English Coach : notifications toutes les 30 minutes avec Supabase Cron (pg_cron + pg_net).
-- Remplace un cron Vercel (plan Pro). Aucun secret n'est écrit dans ce fichier :
-- le secret est généré dans Supabase Vault (chiffré) puis copié une seule fois dans Vercel (ENGLISH_CRON_SECRET).

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Génère le secret s'il n'existe pas déjà (64 caractères aléatoires).
select vault.create_secret(
  replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  'english_cron_secret',
  'Secret du cron English Coach'
)
where not exists (select 1 from vault.secrets where name = 'english_cron_secret');

-- Relance idempotente : supprime l'ancienne planification éventuelle.
select cron.unschedule('english-coach-notifications')
where exists (select 1 from cron.job where jobname = 'english-coach-notifications');

-- Toutes les 15 minutes ; le serveur applique ensuite la fréquence choisie (30 min par défaut).
select cron.schedule(
  'english-coach-notifications',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://control-center-fmy-v2.vercel.app/api/english/notifications/cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'english_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Lecture du secret (à copier dans Vercel > ENGLISH_CRON_SECRET, jamais dans le code) :
--   select decrypted_secret from vault.decrypted_secrets where name = 'english_cron_secret';
-- Vérification : select * from cron.job_run_details order by start_time desc limit 5;
-- Arrêt : select cron.unschedule('english-coach-notifications');
