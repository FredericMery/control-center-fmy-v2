-- English Coach — analyse des coûts réels. LECTURE SEULE (select uniquement).
-- Remplacer TON_EMAIL. Période : 30 derniers jours (modifiable dans params).
--
-- Origine des chiffres :
--  * rt-settle + rt-reserve  = coût RÉEL temps réel (calculé d'après l'objet `usage` renvoyé par OpenAI, tarifs officiels) ;
--  * rt-reserve seul         = RÉSERVATION (estimation prudente, jamais une consommation) ;
--  * chat / report / assessment / daily-report / context-suggest / stt / tts = ESTIMATIONS INTERNES (tokens x tarif configuré).
--  * Le modèle n'est pas enregistré par ligne : Mini/Premium est INFÉRÉ (scénario avant le passage au tout-Mini = Premium).
--    Renseigner `mini_only_since` avec la date de mise en service de l'étape 1.

with params as (
  select (select id from auth.users where email = 'TON_EMAIL') as uid,
         now() - interval '30 days' as since,
         timestamptz '2099-01-01' as mini_only_since
),
logs as (
  select l.*, replace(l.service, 'english:', '') as svc
  from public.ai_usage_logs l, params p
  where l.user_id = p.uid and l.service like 'english:%' and l.created_at >= p.since
),
kinds as (
  select case
           when svc like 'rt-reserve:%' then 'rt-reserve'
           when svc like 'rt-settle:%' then 'rt-settle'
           when svc like 'chat:%' then 'chat'
           when svc like 'report:%' then 'bilan'
           when svc like 'assessment:%' then 'evaluation'
           when svc in ('stt') then 'transcription'
           when svc in ('tts') then 'lecture_audio'
           else svc end as feature,
         svc, cost_estimate, created_at,
         case when svc ~ '^rt-(reserve|settle):' then substring(svc from '[0-9a-f-]{36}$') end as session_id
  from logs
),
rt as (
  select session_id,
         sum(cost_estimate) filter (where feature = 'rt-reserve') as reserved_usd,
         sum(cost_estimate) filter (where feature = 'rt-settle') as settle_adj_usd,
         count(*) filter (where feature = 'rt-settle') as settle_rows
  from kinds where session_id is not null group by session_id
),
rt_sessions as (
  select r.session_id, s.kind, s.duration_sec, s.created_at,
         r.reserved_usd,
         r.reserved_usd + coalesce(r.settle_adj_usd, 0) as actual_usd,   -- réservation + régularisation = coût réel
         (r.settle_rows = 0) as unsettled,
         case when s.kind = 'scenario' and s.created_at < (select mini_only_since from params) then 'premium (inféré)' else 'mini' end as model
  from rt r join public.english_sessions s on s.id::text = r.session_id
)
-- 1) Par fonctionnalité (somme, nombre de lignes, moyenne par ligne)
select '1_par_fonctionnalite' as section, feature as libelle,
       round(sum(cost_estimate)::numeric, 4) as total_usd, count(*) as lignes,
       round(avg(cost_estimate)::numeric, 5) as moyenne_usd,
       case when feature in ('rt-reserve','rt-settle') then 'réservation / régularisation' else 'estimation interne' end as nature
from kinds group by feature
union all
-- 2) Temps réel par modèle : coût réel, minutes, coût moyen par minute et par session
select '2_temps_reel_par_modele', model,
       round(sum(actual_usd)::numeric, 4), count(*),
       round((sum(actual_usd) / nullif(sum(duration_sec) / 60.0, 0))::numeric, 4),
       'coût réel OpenAI (usage) ; USD par minute en colonne moyenne'
from rt_sessions where not unsettled group by model
union all
select '2b_cout_moyen_par_session', model,
       round(sum(actual_usd)::numeric, 4), count(*),
       round(avg(actual_usd)::numeric, 4), 'coût réel moyen par session'
from rt_sessions where not unsettled group by model
union all
-- 3) Réservé vs régularisé
select '3_reserve_vs_regularise', 'total',
       round(sum(reserved_usd)::numeric, 4), count(*),
       round((sum(reserved_usd) - sum(actual_usd))::numeric, 4), 'colonne moyenne = surestimation de la réservation (USD)'
from rt_sessions where not unsettled
union all
-- 4) Réservations non régularisées (budget bloqué à tort tant qu'elles existent)
select '4_reservations_non_regularisees', session_id,
       round(reserved_usd::numeric, 4), 1, null, 'à régulariser (session jamais clôturée)'
from rt_sessions where unsettled
union all
-- 5) Bilans : coût moyen par bilan
select '5_cout_moyen_bilan', 'bilan', round(sum(cost_estimate)::numeric, 4), count(*), round(avg(cost_estimate)::numeric, 5), 'estimation interne'
from kinds where feature = 'bilan'
order by 1, 2;
