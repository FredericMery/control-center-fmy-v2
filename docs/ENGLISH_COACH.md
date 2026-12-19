# English Coach

Domaine d'apprentissage de l'anglais professionnel intégré à « + » (`/dashboard/english`).

## Mise en route

1. Exécuter `migrations/create-english-coach.sql` dans l'éditeur SQL Supabase (non destructif, RLS `english_own_rows` sur toutes les tables).
2. Variables d'environnement (Vercel) :
   - Déjà présentes : `OPENAI_API_KEY`, `SUPABASE_*`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.
   - `ENGLISH_CRON_SECRET` : requis, authentifie le cron (valeur identique au secret `english_cron_secret` de Supabase Vault). Distinct du `CRON_SECRET` natif de Vercel.
   - Optionnelles : `VAPID_SUBJECT`, `ENGLISH_ACTION_SECRET` (signature des actions de notification, sinon dérivée de la clé service), `ENGLISH_MODEL_CHAT`, `ENGLISH_MODEL_ANALYSIS`, `ENGLISH_MODEL_STT`, `ENGLISH_MODEL_TTS`, `ENGLISH_MODEL_REALTIME`, `ENGLISH_COST_*`, `ENGLISH_DEFAULT_DAILY_BUDGET_USD`.
3. Notifications toutes les 30 min : **Supabase Cron** (pas de cron Vercel, donc pas de plan Pro). Exécuter `migrations/english-coach-cron.sql` dans l'éditeur SQL Supabase : il génère le secret dans Supabase Vault (jamais dans le code). Copier ce secret dans Vercel (`ENGLISH_CRON_SECRET`), puis redéployer.
4. iPhone : installer l'app sur l'écran d'accueil (PWA), puis activer les notifications depuis « Aujourd'hui ».

## Architecture

- `lib/english/` : services (config, curriculum, scheduler, srs, openai, memory, notifier, sessions, stats…).
- `app/api/english/*` : routes authentifiées (`getUserIdFromRequest`), filtrées par `user_id`.
- `components/english/` et `app/dashboard/english/` : UI (10 espaces).
- `worker/index.js` : réception push et actions (Commencer, +10 min, +30 min, Passer).

## Points d'attention

- Aucun enregistrement audio n'est conservé (transcription puis abandon).
- Mode temps réel (WebRTC, jeton éphémère) : endpoints et noms d'événements à valider avec votre compte ; repli automatique sur le mode enregistrement → transcription → IA → voix.
- Limitation de consommation persistante (Supabase, `ai_usage_logs`) : budget quotidien et plafond anti-rafale (90 appels/minute/utilisateur). Le temps réel est facturé à l'avance (minutes prévues).
- Modèles par défaut : `gpt-realtime-2.1`, `gpt-transcribe`, `gpt-4.1-mini`, lecture vocale `gpt-realtime-2.1-mini` via l'API Realtime (l'API Speech/TTS s'arrête le 2027-01-06), avec la voix du navigateur en secours. `gpt-4o-mini-transcribe` (repli de transcription) s'arrête le 2027-02-26.
- Retour arrière : `migrations/english-coach-rollback.sql`. Test d'accès aux modèles : Réglages English → « Tester maintenant ».
- Le module apparaît par défaut dans le tableau de bord ; s'il a déjà personnalisé ses modules, l'activer dans les paramètres.
- Les documents professionnels se collent en texte (pas d'import PDF).
