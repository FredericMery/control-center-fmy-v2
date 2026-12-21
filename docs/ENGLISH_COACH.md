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

## Conversation vocale : tours de parole, durée, budget

- VAD : `semantic_vad` (eagerness `low`), réduction de bruit `near_field`, AEC/NS/AGC côté navigateur, `max_output_tokens` 220, consignes strictes (une question puis silence).
- Modèles : `gpt-realtime-2.1-mini` par défaut (conversation, bilan du jour), `gpt-realtime-2.1` pour les jeux de rôle (`ENGLISH_MODEL_REALTIME`, `ENGLISH_MODEL_REALTIME_LIGHT`).
- Budget : réservation unique par session (`english:rt-reserve:<id>`), régularisée à la clôture (`english:rt-settle:<id>`) avec le coût réel calculé depuis `usage` de `response.done` (`lib/english/billing.ts`). Une nouvelle session est refusée si le budget restant < réservation. Le bilan (appel essentiel) reste possible jusqu'à 3x le budget.
- Durée : compte à rebours, phrase de conclusion à l'échéance, coupure + bilan automatique à +30 s, jeton refusé après cible+3 min.
- Limite technique : le flux audio va directement navigateur ↔ OpenAI ; le serveur ne peut pas couper l'appel (pas de timer en serverless). Garde-fous : jeton 10 min, réservation, refus des nouveaux jetons, `max_output_tokens`.
- Bilan : relançable (`Relancer le bilan`) sans rouvrir la voix ; les échanges sont sauvegardés au fil de l'eau.

## Moteur conversationnel temps réel (v2)

- Détection de parole, fin de tour, réponse et interruption : **natifs OpenAI** (`semantic_vad`, `eagerness: low`, `create_response: true`, `interrupt_response: false` (le bruit ne coupe pas le coach ; bouton Interrompre)). Plus de filtre d'écho, de coupure du micro ni de `response.create` manuel (hors message d'accueil, relance de secours et clôture).
- `lib/english/conversationMachine.ts` : machine à états pure (connexion, coach parle, attente utilisateur, utilisateur parle, analyse, fin, erreur) avec délais de sécurité (relance de réponse limitée à 2 fois, retour à l'écoute, clôture manuelle d'un tour bruité). Un silence n'est jamais interprété comme une réponse.
- Diagnostic réservé aux déploiements Preview (bouton « Diagnostic » : journal horodaté, copie du rapport sans clé ni secret).
- Tests : `npm run test:english` (node:test, sans dépendance).
- Point de restauration Git : tag `english-coach-before-realtime-rework`.
- Lecture audio : l'indicateur « source » affiche cache, openai ou navigateur.

## Étape 1 — sélecteur intelligent (« le code décide, l'IA rédige »)

- `lib/english/selector.ts` (pur, sans IA) choisit l'exercice : répartition cible 50 % oral / 30 % écoute / 10 % écrit / 10 % grammaire, **mesurée en durée effective sur 7 jours** (réglable dans les réglages, `practice_mix`). Les révisions comptent dans la modalité réellement utilisée.
- Priorités : déficit de répartition, grammaire fragile, erreurs récurrentes, écart écoute/oral, scénario du jour, expressions dues (≥ 3) et notions maîtrisées à revérifier (3, 7, 14, 30, 60 jours). Jamais deux fois le même exercice de suite. Dernier jour : évaluation finale.
- Chaque session enregistre `selection_reason` (source, catégorie, phase, justification). Le tableau de bord affiche l'exercice recommandé avec « Pourquoi ? » (`GET /api/english/next`, lecture seule).
- Secours : toute erreur du sélecteur bascule sur l'ancienne rotation (`pickSessionKind`). Le code tolère l'absence de la migration `migrations/english-coach-step1.sql`.
- Tous les modèles temps réel sont Mini (scénarios compris). Le modèle Premium nécessite une autorisation explicite.
- « Responsabilités » est désormais injecté dans le contexte du coach.

## Cron — procédures (le cron n'est PAS activé)

Ne jamais afficher la valeur du secret.

1. **Vérifier le secret (noms seulement)** : `select name, created_at from vault.secrets where name = 'english_cron_secret';` et, dans Vercel > Settings > Environment Variables, la présence de `ENGLISH_CRON_SECRET` en Preview et Production.
2. **Test manuel (aucun effet)** : appeler `POST /api/english/notifications/cron?user=<ton uuid>&dry=1` avec `Authorization: Bearer <secret>`. `user` limite le cron à un seul utilisateur (uuid validé) ; `dry=1` ne crée aucune session, n'envoie aucune notification, n'expire rien et ne fait aucun appel OpenAI : la réponse liste `planned`. 401 = secret différent ; 200 = secret identique.
3. **Test réel ciblé** : même appel sans `dry=1` mais avec `user=<ton uuid>` (une notification pour toi uniquement, dans tes horaires).
4. **Activation (uniquement avec accord)** : exécuter `migrations/english-coach-cron.sql` (planifie le cron toutes les 15 min). Commencer par une fréquence prudente dans les réglages.
5. **Arrêt immédiat** : `select cron.unschedule('english-coach-notifications');`
6. **Réception iPhone** : application ajoutée à l'écran d'accueil (domaine de production), notifications activées dans Réglages, un appel réel ciblé (3), puis vérifier la réception et les boutons Commencer/Reporter.

Le cron respecte horaires, jours, pauses, indisponibilités, fréquence et budget (aucune session proposée si le budget restant ne couvre pas sa réservation) ; les sessions non ouvertes expirent au bout d'une heure (aucune accumulation) et ne déclenchent aucun appel OpenAI.

## Budget v2 (réservations atomiques)
- Migration `migrations/english-coach-budget-v2.sql` (exécutée), retour arrière `…-rollback.sql`.
- Toute opération payante : réserver (budget du jour Europe/Paris + programme, atomique) → marquer démarrée (une seule autorisation) → exécuter → régulariser. Clés d'opération idempotentes.
- Taux de réservation vocal 0,028 $/min (`ENGLISH_RESERVE_RATE_MINI`), enveloppe de clôture 0,03 $/session (comptée une seule fois, utilisée par le bilan).
- Natures distinctes : réservé (table de réservations), mesuré / estimé (`ai_usage_logs.cost_kind`), facturé (rapprochement, jamais additionné).
- Plafond global du programme : `program_budget_enforced = false` tant que non activé explicitement. Les plafonds ne changent jamais automatiquement.
- Aucun repli ne contourne le plafond quotidien (l'ancien mode « essentiel » à 3x a été supprimé). Le repli sur l'ancien contrôle n'a lieu que si les fonctions SQL n'existent pas.
- Le plafond n'est pas une garantie absolue : la fermeture serveur d'un appel WebRTC (`/hangup`) reste à étudier (call_id via l'en-tête Location non vérifié sur Safari).
- Tableau de bord : consommation du jour, réservations actives, dépense et projection du programme, alerte à 80 %.

## Mémoire pédagogique (code, sans appel IA)
- `lib/english/pedagogy.ts` : difficultés récurrentes (≥ 2 occurrences), résolution des erreurs quand la règle est maîtrisée (≥ 80), consigne de la séance suivante si l'IA n'en fournit pas.
- Révisions espacées : 3, 7, 14, 30, 60 jours (`srs.ts`).

## Centre budgétaire (lot 1)

Page `/dashboard/english/budget` : indicateurs, coûts unitaires pondérés, historique jour par jour avec détail par session, graphiques SVG, qualité des données (réservé ≠ dépensé ≠ facturé) et édition **explicite** des plafonds (confirmation obligatoire, jamais automatique). Lecture seule sur `ai_usage_logs` : aucun appel IA. Code : `lib/english/budgetStats.ts` (pur, testé), `budgetCenter.ts`, `app/api/english/budget`.

## Quiz intelligents (lot 2)

- Page `/dashboard/english/quiz` (hub, 7 modes, reprise, historique, réglages des quiz surprises) et `/quiz/[id]` (une question à la fois, correction immédiate, reformulation, écoute, voix via `/api/english/stt`, bilan /20).
- Sélection **par le code** (`lib/english/quizEngine.ts`) : 8 difficultés / 6 récents / 4 anciens / 2 maîtrisés, redistribué selon les données, 2 questions max par notion, jamais d'historique inventé (quiz plus court ou refus si < 3 questions).
- Questions de vocabulaire et d'erreurs **locales** ; une seule génération IA groupée (service `quiz-gen:<id>`) pour grammaire/conjugaison/pro ; arbitrage IA (`quiz-grade:<id>`) uniquement pour les réponses ouvertes ambiguës. Tout passe par le contrôle budgétaire v2 ; si le budget manque, le quiz reste jouable en questions locales.
- Mémoire commune : `reviewVocabulary`, `trackGrammar`, `english_mistakes` et la répétition espacée existante (pas de moteur parallèle). Une mauvaise réponse raccourcit l'intervalle de révision ; le coach vocal et le bilan du jour réutilisent ces données.
- Stockage **sans migration** dans `english_exercises` (`kind` = `quiz`, `quiz_settings`, `quiz_notice`). Une table dédiée pourrait venir plus tard (optionnel).
- Quiz surprise : planifié par `planQuizSlots` (heures pseudo-aléatoires, jours/plages/intervalle), intégré à `notifier.ts` (remplace une sollicitation, jamais pendant une séance ou si une séance est en attente). La notification ne génère rien ; le quiz est créé au clic. **Le cron reste désactivé.**
- Coût : le coût d'un quiz = lignes `ai_usage_logs` dont `session_id` = id du quiz (+ STT pendant le quiz). Prévision : ≈ 0,002 à 0,01 $ par quiz.

## Adaptation quotidienne du programme

- Code : `lib/english/programAdapt.ts` (décisions pures, testées) et `programAdaptData.ts` (lecture des signaux, écriture). **Aucun appel IA, aucune migration.**
- Signaux sur 7 jours : résultats des quiz (par catégorie, dont compréhension et oral), temps réel et part de parole, vocabulaire fragile ou en retard, grammaire fragile ou acquise, erreurs récurrentes, échéances (`upcoming_meetings`).
- Décisions : tendance (renforcement / normal / accélération), difficulté, priorités réparties en rotation sur les jours restants, révision légère des notions déjà acquises, nouveautés dosées, renfort oral. Les révisions espacées (moteur SRS) restent inchangées.
- Écriture : uniquement les jours **à venir** (`english_daily_plans.focus` + `adapted_notes`). La trame d'origine est gardée dans `focus.base`, donc l'adaptation n'est jamais cumulative. Jours passés et acquis intacts. Journal des 20 dernières adaptations dans `english_programs.plan.adaptations`.
- Déclenchement : à la génération du bilan du jour, au passage du cron « bilan » (le cron reste désactivé) et via le bouton gratuit « Recalculer » de la page Programme.
- Le coach vocal reçoit les priorités, la difficulté et les consignes orales via `context.ts` (moteur vocal inchangé).

## Évaluation initiale (Realtime + diagnostic micro)

- Cause du « Je n'ai rien entendu » : l'évaluation était exclue du moteur Realtime et utilisait l'enregistrement par tour. Le format était deviné (`audio/webm` annoncé comme supporté), l'enregistrement n'avait pas de timeslice, et toute petite taille de fichier (y compris une panne technique) affichait « rien entendu ».
- Correctif : `lib/english/audioFormat.ts` (MP4 privilégié sur Safari, extension réelle, `start(1000)`, niveau sonore mesuré). Silence réel, panne technique, budget et erreur de transcription ont chacun un message distinct.
- L'évaluation utilise désormais le moteur Realtime Mini existant (mains libres), avec consignes d'entretien adaptatif (`ASSESSMENT_RULES` dans `prompts.ts`). Saisie écrite en secours conservée.
- Avant démarrage : `/api/english/assessment-plan` (lecture seule) affiche budget disponible, coût estimé et réservation pour 14 min ou 8 min ; budget insuffisant → version courte ou report. Aucun plafond modifié.
- Bilan, CECRL (estimation pédagogique), création du programme 15 jours et profil : inchangés (`finishSession` / `persistAssessment`).
- Limites : pas de test sur appareil ni payant effectué ; les compétences non observées dépendent du prompt de bilan (« reste conservateur »).

## Fiabilisation des échanges vocaux (phrases coupées, naturel)

- **Cause des phrases interrompues** : `max_output_tokens: 220` dans la session Realtime (`createRealtimeSecret`). Les jetons audio sont consommés vite : la réponse était stoppée par OpenAI en plein milieu (`response.done` avec `status=incomplete`, `raison=max_output_tokens`), la transcription affichée étant elle aussi tronquée. Ce n'était ni le micro, ni Safari, ni la lecture. Le plafond est un garde-fou (600) : la brièveté vient des consignes (≈30 mots, toujours terminer ses phrases). Le coût n'augmente pas (on ne paie que les jetons générés).
- **État du moteur** : la parole n'était rendue qu'à la fin de génération, pas de lecture. `ConvModel.audioPlaying` distingue désormais fin de génération et fin effective de lecture (`audio_stopped`).
- **Reprise** : si une réponse est tout de même coupée par la limite, une seule phrase de reprise (≤ 20 mots) est demandée après la fin de lecture, jamais en boucle (compteur remis à zéro à chaque prise de parole). Interruption volontaire : aucune reprise.
- **Naturel** : `NATURAL_TEACHER_RULES` (prompts.ts) : demandes orales (répéter, ralentir, traduire, exemple, « un instant »…) traitées comme des échanges normaux, silences et hésitations acceptés, encouragements variés, corrections ciblées. Évaluation : réponses spontanées vs après aide distinguées.
- **Diagnostic** : le journal indique réponse complète / incomplète (motif), annulée, en échec, lecture audio terminée ou interrompue.
- **Audit des modules** : conversations, mises en situation, compréhension orale, synthèse du jour et évaluation = Realtime (WebRTC, fin gérée par la machine à états). Quiz, flashcards, vocabulaire, corrections, boutons 🔁 / Traduction / Explique-moi = TTS HTTP (`useSpeech`) : l'audio complet est généré puis lu jusqu'à `onended`, avec cache et repli navigateur ; pas de risque de coupure de phrase, non migré vers Realtime (plus économique). Enregistrements (quiz, flashcards, STT) : extension dérivée du vrai format (iPhone = MP4).
- **À valider sur iPhone** (non automatisable) : phrases complètes, demandes orales, hésitations, trois conversations successives, évaluation complète.

## Pédagogie orale : faire parler l'apprenant

Évolution uniquement pédagogique + interface ; moteur vocal, micro, Realtime et lecture audio inchangés.

- **Temps de parole** : consignes (`SPEAKING_TIME_RULES`, prompts.ts) : questions de 6 à 12 mots, cible indicative 75 % apprenant / 25 % coach, boucle « question → réponse → correction courte → répétition → vérification → suite ». Erreurs mineures ignorées. Exercices de compréhension orale inchangés.
- **« Vocabulaire pour t'aider »** (`VocabHelpPanel`, `vocabHelp.ts`) : 3 à 6 mots selon le niveau (moins avec la progression), choisis localement (lexique professionnel par thème + mots en difficulté de l'apprenant, mots maîtrisés exclus). Aucun appel IA, aucune latence. Masquable (mémorisé). Écoute 🔊 via la lecture existante (`useSpeech`), active uniquement quand c'est à l'apprenant de parler.
- **Mémoire** : proposés ≠ utilisés ≠ bien utilisés ≠ utilisés avec difficulté (`classifyVocabUsage`). À la fin de session, seuls les mots réellement utilisés passent par `upsertVocabulary` / `reviewVocabulary` (répétition espacée existante → flashcards et quiz). Un mot simplement affiché n'est pas acquis. Aucune nouvelle table : les mesures sont stockées dans `report.pedagogy` (jsonb).
- **Évaluation initiale** : l'aide est facultative ; le bilan IA est informé qu'elle était affichée et ses mots ne comptent pas comme vocabulaire spontané.
- **Bilan** : temps de parole estimé d'après le nombre de mots (pas la durée audio), corrections significatives et reprises correctes, mots pratiqués ; « mesure non fiable » si la session est trop courte.

## Deux modes d'interaction (identification visuelle)

- **Conversation naturelle** (vert, « Mains libres ») : conversation, scenario, daily_summary, assessment, final_assessment. Realtime, sans toucher l'écran.
- **Exercice guidé** (bleu, « Étape par étape ») : review, listening, translation, conjugation, sentence, pronunciation, flashcards, quiz (micro manuel, action attendue indiquée à chaque étape). `writing` est en texte.
- Source unique : `lib/english/interactionMode.ts` ; composant `ModeBadge`. Affiché dans CoachSession (en-tête + bandeau d'état/action), sur les points d'entrée, le quiz et les flashcards.
- Seul changement de comportement : `final_assessment` passe en Realtime (conversation).
- Vocabulaire contextuel : bandeau horizontal défilable, masquable (clé `english-vocab-help`). Logique de sélection inchangée.
