create role service_role; create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key default gen_random_uuid());
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create table public.ai_usage_logs(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), provider text not null, service text not null, tokens_used int not null default 0, cost_estimate numeric(12,6) not null default 0, created_at timestamptz not null default now());
create table public.english_notification_settings(user_id uuid primary key references auth.users(id), daily_budget_usd numeric not null default 2);
create table public.english_programs(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), status text not null default 'active', start_date date not null, days int not null default 15, created_at timestamptz not null default now());
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
insert into public.english_notification_settings(user_id,daily_budget_usd) values ('00000000-0000-0000-0000-00000000000a',1),('00000000-0000-0000-0000-00000000000b',1);
insert into public.english_programs(user_id,start_date) values ('00000000-0000-0000-0000-00000000000a',current_date-2);
