# Agenda H+ – Preview
## Parcours
- Accueil → Planning : jour / semaine / mois, liste, assistant, création et consultation.
- Accueil → + → Agenda : création directement dans le calendrier sélectionné.
- Paramètres Agenda : Outlook, Apple iCloud privé, Google (si OAuth configuré), calendrier par défaut, affichage, inclusion dans les disponibilités.
- Ancien agenda et workflow de propositions conservés dans « Fonctions avancées ».
- Outlook est prioritaire lorsque son calendrier principal est disponible et que l’utilisateur n’a pas encore réglé de préférence.
- Les rendez-vous simples dont l’utilisateur est propriétaire sont modifiables/supprimables; invités, récurrences, journées entières et calendriers non modifiables restent en lecture seule. Pas d’invitations automatiques. Les notes externes ne sont pas écrasées lors d’une édition.
- Lecture des calendriers Outlook/Google/iCloud en direct lors de l’ouverture, focus, actualisation, interrogation et vérification avant écriture. Réactualisation visible toutes les deux minutes. Aucun cron de synchro ni promesse de push instantané; calendrier iPhone Outlook suit sa propre synchronisation. Les données en cache de ces fournisseurs sont évitées dans la vue principale.
- L’assistant interprète la demande avec OpenAI (si OPENAI_API_KEY est présente; CALENDAR_AI_MODEL optionnel, gpt-4.1-mini par défaut), puis interroge les véritables événements côté serveur. Les événements ne sont pas envoyés au modèle. Mode local limité si IA indisponible. Les disponibilités partielles ne sont pas présentées comme garanties.
- Création/modification/suppression explicites uniquement. Conflits ou source inaccessible nécessitent une confirmation spécifique. Prévisualisations partagent potentiellement Supabase et comptes réels: utiliser un événement de test et éviter les rendez-vous importants.

## Configuration
- Outlook: variables existantes MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID (facultative), MICROSOFT_REDIRECT_URI. URL HTTPS exacte de l’environnement + /api/calendar/callback/microsoft, déclarée dans Entra. Les connexions existantes peuvent être réutilisées si autorisées et accessibles. Nouvelle connexion nécessite une URL correspondant à la Preview.
- Google (optionnel): GOOGLE_CALENDAR_CLIENT_ID, GOOGLE_CALENDAR_CLIENT_SECRET, GOOGLE_CALENDAR_REDIRECT_URI, avec URL HTTPS exacte + /api/calendar/callback/google et autorisations Calendar Events et Calendar List readonly. Pas de connexion fictive si non configuré. Un compte par fournisseur, plusieurs calendriers par compte.
- OAuth state signé et lié à un cookie de courte durée, sans redirection externe arbitraire. CALENDAR_OAUTH_STATE_SECRET optionnelle (sinon clé serveur Supabase existante). Aucun jeton renvoyé par /api/calendar/sources.
- Pas de migration SQL nécessaire pour l'architecture actuelle; paramètres enregistrés dans scheduling_preferences.metadata.agenda_workspace. Les nouveaux connecteurs reprennent les champs de calendar_sources existants. Vérifier autorisations et contraintes réelles lors de test.
- Édition de séries/invitations, modifications vocales automatiques, drag-and-drop et rappels push H+ dédiés restent à développer/tester. Aucun changement de SW, VAPID, cron ou production.

## Tests
node --test tests/agenda-workspace/*.cjs
Tester sur iPhone: lecture d’un événement existant, créer « Test H+ » dans Outlook, vérifier dans Calendrier iOS, déplacer depuis H+, modifier depuis iOS et actualiser H+, supprimer uniquement le test. Tester une recherche de disponibilité, un conflit, une connexion expirée et une source en lecture seule.

## iCloud privé et calendriers partagés
- PWA seulement : aucune installation native, aucune API locale EventKit. L'iPhone synchronise ses calendriers comme avant; H+ interroge directement les mêmes fournisseurs.
- Apple iCloud : créer un mot de passe spécifique H+ sur account.apple.com, section Connexion et sécurité, puis renseigner l'identifiant Apple et ce mot de passe dans H+ Preview. Ne pas utiliser le mot de passe Apple principal et ne jamais activer le partage public. La découverte CalDAV récupère les collections VEVENT visibles et leurs droits; lecture seule si droits d'écriture non confirmés.
- Identifiants iCloud chiffrés AES-256-GCM, associée à l'identifiant H+; clé dédiée CALENDAR_CREDENTIAL_KEY (32 caractères ou plus; stable sur les environnements partageant la même base) ou clé serveur Supabase existante. Révoquer le mot de passe spécifique côté Apple pour invalider l'accès; déconnexion H+ supprime le secret enregistré. Aucun identifiant dans les logs/JSON client. Compatibilité sans migration: source provider manual avec metadata.adapter=icloud-caldav-v1; il apparaît comme iCloud dans le nouvel agenda. Les anciennes pages ne gèrent pas ce connecteur.
- Les points d'accès CalDAV sont strictement HTTPS Apple et les redirections sont contrôlées. Lecture récurrente via expansion serveur, ou expansion locale bornée lorsque possible; une récurrence complexe non vérifiée entraîne un avertissement, jamais une disponibilité garantie. Les séries et invitations ne sont pas modifiées. Édition de rendez-vous simples via ETag et préconditions; notes et alarmes existantes préservées.
- Outlook utilise également la permission Calendars.ReadWrite.Shared si consentie; l'administrateur Microsoft 365 peut la soumettre à autorisation. Préférences existantes respectées; à la première configuration anniversaires et jours fériés sont informatifs, les autres calendriers comptent dans les disponibilités.
- Test réel requis avec Outlook et iCloud/Famille: vérifier liste de calendriers, couleurs et droits, lire un événement partagé, créer puis supprimer un rendez-vous test simple dans un calendrier modifiable et constater la mise à jour iPhone. Les tests locaux utilisent des réponses simulées, aucune connexion Apple/Microsoft réelle.
