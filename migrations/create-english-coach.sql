-- English Coach : domaine d'apprentissage de l'anglais professionnel.
-- Migration non destructive, exécutée dans une transaction (tout ou rien). Nécessite PostgreSQL 15+ (Supabase).
-- Toutes les tables sont isolées par user_id via RLS ; l'API serveur utilise la service role
-- et filtre systématiquement par user_id.

begin;

-- Garde-fou : la consommation IA (budget et limite de débit) est lue dans la table existante ai_usage_logs.
do $$
begin
  if to_regclass('public.ai_usage_logs') is null then
    raise exception 'Table public.ai_usage_logs absente : exécuter migrations/ai-memory-system.sql d''abord.';
  end if;
end;
$$;

create extension if not exists pgcrypto;

-- Profil linguistique ------------------------------------------------------
create table if not exists public.english_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'assessed')),
  cefr text,
  listening int,
  speaking int,
  vocabulary int,
  conjugation int,
  grammar int,
  fluency int,
  recurring_difficulties jsonb not null default '[]'::jsonb,
  goals jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Univers professionnel -----------------------------------------------------
create table if not exists public.english_professional_context (
  user_id uuid primary key references auth.users(id) on delete cascade,
  job_title text not null default '',
  company text not null default '',
  sector text not null default '',
  products text not null default '',
  clients text not null default '',
  responsibilities text not null default '',
  jargon text not null default '',
  interlocutors text not null default '',
  objectives text not null default '',
  upcoming_meetings text not null default '',
  documents jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Paramètres (notifications, voix, budget, conservation) ---------------------
create table if not exists public.english_notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  mode text not null default 'intensive' check (mode in ('intensive', 'standard', 'flexible')),
  timezone text not null default 'Europe/Paris',
  start_time text not null default '08:00',
  end_time text not null default '19:00',
  interval_minutes int not null default 30 check (interval_minutes between 15 and 480),
  session_minutes int not null default 5 check (session_minutes between 2 and 30),
  program_days int not null default 15 check (program_days between 5 and 60),
  days_of_week int[] not null default '{1,2,3,4,5,6,7}',
  lunch_start text not null default '12:30',
  lunch_end text not null default '14:00',
  unavailable jsonb not null default '[]'::jsonb,
  daily_goal_minutes int not null default 45,
  paused_until timestamptz,
  snooze_until timestamptz,
  voice text not null default 'alloy',
  speech_speed numeric not null default 1.0,
  difficulty text not null default 'adaptive',
  oral_ratio int not null default 50,
  explain_lang text not null default 'fr',
  themes jsonb not null default '[]'::jsonb,
  strictness text not null default 'balanced' check (strictness in ('lenient', 'balanced', 'strict')),
  daily_budget_usd numeric not null default 2,
  retain_conversations boolean not null default true,
  retention_days int not null default 90,
  keep_audio boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Programmes et plans journaliers --------------------------------------------
create table if not exists public.english_programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'main' check (kind in ('main', 'consolidation')),
  start_date date not null,
  days int not null default 15,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  level_start text,
  plan jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists english_programs_user_idx on public.english_programs (user_id, status);

create table if not exists public.english_daily_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  program_id uuid not null,
  day_number int not null,
  plan_date date not null,
  theme text not null,
  objectives jsonb not null default '[]'::jsonb,
  focus jsonb not null default '{}'::jsonb,
  adapted_notes text,
  status text not null default 'planned',
  created_at timestamptz not null default now(),
  unique (program_id, day_number),
  foreign key (program_id, user_id) references public.english_programs (id, user_id) on delete cascade
);

-- Sessions -----------------------------------------------------------------------
create table if not exists public.english_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  program_id uuid,
  day_number int,
  kind text not null,
  title text not null default '',
  objective text not null default '',
  topic text,
  scenario_id text,
  status text not null default 'planned'
    check (status in ('planned', 'notified', 'in_progress', 'completed', 'skipped', 'snoozed', 'expired')),
  mode text,
  slot_key text,
  scheduled_at timestamptz not null default now(),
  notified_at timestamptz,
  snoozed_until timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  duration_sec int not null default 0,
  speaking_sec int not null default 0,
  target_minutes int not null default 5,
  transcript jsonb not null default '[]'::jsonb,
  report jsonb,
  ending_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (program_id, user_id) references public.english_programs (id, user_id) on delete set null (program_id)
);
create unique index if not exists english_sessions_slot_uidx
  on public.english_sessions (user_id, slot_key) where slot_key is not null;
create index if not exists english_sessions_user_idx on public.english_sessions (user_id, created_at desc);

-- Exercices et résultats --------------------------------------------------------------
create table if not exists public.english_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid,
  kind text not null,
  topic text,
  level text,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.english_sessions (id, user_id) on delete cascade
);

create table if not exists public.english_exercise_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid,
  kind text not null,
  prompt text,
  user_answer text,
  correct boolean,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.english_sessions (id, user_id) on delete cascade
);
create index if not exists english_exercise_results_user_idx on public.english_exercise_results (user_id, created_at desc);

-- Mémoire pédagogique : vocabulaire, grammaire, erreurs ---------------------------------
create table if not exists public.english_vocabulary (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  term text not null,
  term_key text not null,
  translation text not null default '',
  example text not null default '',
  category text not null default 'expressions',
  source text not null default 'exercise' check (source in ('exercise', 'manual', 'assessment')),
  times_seen int not null default 0,
  times_correct int not null default 0,
  times_wrong int not null default 0,
  streak int not null default 0,
  step int not null default 0,
  mastery int not null default 0 check (mastery between 0 and 100),
  last_reviewed_at timestamptz,
  next_review_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, term_key)
);
create index if not exists english_vocabulary_due_idx on public.english_vocabulary (user_id, next_review_at);

create table if not exists public.english_grammar_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text not null,
  kind text not null default 'grammar' check (kind in ('grammar', 'conjugation', 'sentence')),
  attempts int not null default 0,
  correct int not null default 0,
  streak int not null default 0,
  step int not null default 0,
  mastery int not null default 0,
  last_practiced_at timestamptz,
  next_review_at timestamptz not null default now(),
  unique (user_id, topic)
);

create table if not exists public.english_mistakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid,
  category text not null default 'grammar',
  severity text not null default 'minor' check (severity in ('blocking', 'minor')),
  original text not null,
  corrected text not null,
  natural_version text,
  explanation_fr text not null default '',
  rule text,
  occurrences int not null default 1,
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.english_sessions (id, user_id) on delete set null (session_id)
);
create index if not exists english_mistakes_user_idx on public.english_mistakes (user_id, resolved, created_at desc);

-- Conversations, bilans, évaluations -------------------------------------------------------
create table if not exists public.english_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid,
  scenario_id text,
  messages jsonb not null default '[]'::jsonb,
  summary text,
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.english_sessions (id, user_id) on delete cascade
);

create table if not exists public.english_daily_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  report_date date not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, report_date)
);

create table if not exists public.english_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('initial', 'final')),
  session_id uuid,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (session_id, user_id) references public.english_sessions (id, user_id) on delete set null (session_id)
);

-- Ajout atomique de messages au transcript (évite les écrasements entre requêtes concurrentes).
create or replace function public.english_append_transcript(
  p_session uuid, p_user uuid, p_messages jsonb, p_speaking int, p_duration int
) returns void
language sql
security invoker
as $$
  update public.english_sessions
  set transcript = coalesce(transcript, '[]'::jsonb) || p_messages,
      speaking_sec = speaking_sec + greatest(p_speaking, 0),
      duration_sec = greatest(duration_sec, p_duration)
  where id = p_session and user_id = p_user and status <> 'completed';
$$;
revoke all on function public.english_append_transcript(uuid, uuid, jsonb, int, int) from public, anon, authenticated;
grant execute on function public.english_append_transcript(uuid, uuid, jsonb, int, int) to service_role;

-- Une seule conversation archivée par session.
create unique index if not exists english_conversations_session_uidx
  on public.english_conversations (session_id);

-- RLS : chaque utilisateur ne voit que ses lignes ---------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'english_profiles', 'english_professional_context', 'english_notification_settings',
    'english_programs', 'english_daily_plans', 'english_sessions', 'english_exercises',
    'english_exercise_results', 'english_vocabulary', 'english_grammar_progress',
    'english_mistakes', 'english_conversations', 'english_daily_reports', 'english_assessments'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('grant all on public.%I to service_role', tbl);
    if not exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = tbl and policyname = 'english_own_rows'
    ) then
      execute format(
        'create policy english_own_rows on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)',
        tbl
      );
    end if;
  end loop;
end;
$$;

commit;
