# Agenda H+ – Preview
## Parcours
- Accueil → Planning : jour / semaine / mois, liste, assistant, création et consultation.
- Accueil → + → Agenda : création directement dans le calendrier sélectionné.
- Paramètres Agenda : Outlook, Google (si OAuth configuré), calendrier par défaut, affichage, inclusion dans les disponibilités.
- Ancien agenda et workflow de propositions conservés dans « Fonctions avancées ».
- Outlook est prioritaire lorsque son calendrier principal est disponible et que l’utilisateur n’a pas encore réglé de préférence.
- Les rendez-vous simples dont l’utilisateur est propriétaire sont modifiables/supprimables; invités, récurrences, journées entières et calendriers non modifiables restent en lecture seule. Pas d’invitations automatiques. Les notes externes ne sont pas écrasées lors d’une édition.
- Lecture des calendriers Outlook/Google en direct lors de l’ouverture, focus, actualisation, interrogation et vérification avant écriture. Réactualisation visible toutes les deux minutes. Aucun cron de synchro ni promesse de push instantané; calendrier iPhone Outlook suit sa propre synchronisation. Les données en cache de ces fournisseurs sont évitées dans la vue principale.
- L’assistant interprète la demande avec OpenAI (si OPENAI_API_KEY est présente; CALENDAR_AI_MODEL optionnel, gpt-4.1-mini par défaut), puis interroge les véritables événements côté serveur. Les événements ne sont pas envoyés au modèle. Mode local limité si IA indisponible. Les disponibilités partielles ne sont pas présentées comme garanties.
- Création/modification/suppression explicites uniquement. Conflits ou source inaccessible nécessitent une confirmation spécifique. Prévisualisations partagent potentiellement Supabase et comptes réels: utiliser un événement de test et éviter les rendez-vous importants.

## Configuration
- Outlook: variables existantes MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID (facultative), MICROSOFT_REDIRECT_URI. URL HTTPS exacte de l’environnement + /api/calendar/callback/microsoft, déclarée dans Entra. Les connexions existantes peuvent être réutilisées si autorisées et accessibles. Nouvelle connexion nécessite une URL correspondant à la Preview.
- Google (optionnel): GOOGLE_CALENDAR_CLIENT_ID, GOOGLE_CALENDAR_CLIENT_SECRET, GOOGLE_CALENDAR_REDIRECT_URI, avec URL HTTPS exacte + /api/calendar/callback/google et autorisations Calendar Events et Calendar List readonly. Pas de connexion fictive si non configuré. Un compte par fournisseur, plusieurs calendriers par compte.
- OAuth state signé et lié à un cookie de courte durée, sans redirection externe arbitraire. CALENDAR_OAUTH_STATE_SECRET optionnelle (sinon clé serveur Supabase existante). Aucun jeton renvoyé par /api/calendar/sources.
- Pas de migration SQL nécessaire pour l'architecture actuelle; paramètres enregistrés dans scheduling_preferences.metadata.agenda_workspace. Les nouveaux connecteurs reprennent les champs de calendar_sources existants. Vérifier autorisations et contraintes réelles lors de test.
- iCloud/CalDAV direct, édition de séries/invitations, modifications vocales automatiques, drag-and-drop et rappels push H+ dédiés restent à développer/tester. Aucun changement de SW, VAPID, cron ou production.

## Tests
node --test tests/agenda-workspace/*.cjs
Tester sur iPhone: lecture d’un événement existant, créer « Test H+ » dans Outlook, vérifier dans Calendrier iOS, déplacer depuis H+, modifier depuis iOS et actualiser H+, supprimer uniquement le test. Tester une recherche de disponibilité, un conflit, une connexion expirée et une source en lecture seule.

## Priorité iPhone
Le besoin est l'accès à l'agrégateur Calendrier iOS, distinct d'un compte iCloud ou Outlook. La PWA ne peut pas appeler EventKit : le choix « Calendrier de l’iPhone » est mis en avant, mais n’est pas une connexion active. Une future version iOS native doit demander l’accès complet via EventKit, lire les calendriers autorisés et créer sur defaultCalendarForNewEvents, sans doubler les connexions fournisseurs. Les réglages web restent disponibles pour les autres utilisateurs. Aucun changement de calendrier de destination effectif avant disponibilité du pont natif.

## Prototype iOS natif
Le projet Xcode `ios/HPlusPreview` ajoute EventKit via une WebView à origine Preview autorisée. En mode natif, la lecture/écriture se fait sur l'appareil, le calendrier iOS par défaut est dynamique, les connexions fournisseur directes ne sont pas utilisées. Autorisation complète explicite et confirmation native avant écriture. L'assistant utilise un endpoint d'interprétation sans envoyer les événements locaux au serveur, puis calcule les réponses à partir de la lecture EventKit. Voir le README iOS pour la compilation/signature et les tests physiques. Les versions web non natives restent inchangées fonctionnellement.
