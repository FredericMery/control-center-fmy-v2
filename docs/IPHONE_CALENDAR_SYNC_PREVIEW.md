# H+ Calendar Sync — prototype Preview
## Objectif
Agenda professionnel déjà accessible dans Calendrier iPhone → un raccourci → H+.
Aucun événement iCloud ou Microsoft n'est créé, modifié ou supprimé. Aucun titre,
participant, notes, lieu, identifiant du compte ou mot de passe professionnel transféré.
Consentement et permission de l'organisation indispensables. La connexion Outlook
directe reste préférable lorsqu'elle est autorisée. Les calendriers personnels iCloud
restent inchangés. H+ web ne lit pas directement EventKit.

## Test sur iPhone
1. Ouvrir Paramètres Agenda > Agenda pro sur iPhone > Connecter mon agenda pro.
   Confirmer l'autorisation de transfert, indiquer le nom exact du calendrier source
   (pour Fred : Calendrier), copier le prompt et le donner à Apple Intelligence
   dans Raccourcis. Le prototype n'a pas encore de fichier Apple signé ni de lien
   de distribution. Vérifier les filtres et les variables réelles.
2. Générer séparément le code d'association dans H+ (10 minutes, usage unique).
   Ne jamais le transmettre à un chatbot ni le mettre dans le prompt. Copier
   puis exécuter le raccourci et le coller à sa demande. Le jeton retourné doit
   rester dans un fichier de configuration privé du raccourci sur l'iPhone.
3. Vérifier dans H+ le nombre de rendez-vous lus, la date de réception et les
   créneaux Professionnel · iPhone en lecture seule. La déduplication d'intervalles
   identiques peut donner moins de créneaux distincts que de rendez-vous.
4. Tester une deuxième exécution, un rendez-vous test déplacé puis annulé, une
   journée entière sur plusieurs jours, un rendez-vous en cours et l'assistant
   de disponibilité. Ne pas toucher aux vrais rendez-vous de travail.
5. Pour ne pas compter deux fois les mêmes événements, après vérification seulement,
   décocher affichage et disponibilités de l'ancien calendrier iCloud Pro synchroniseé.
   Ne pas supprimer ce calendrier et ne pas désactiver son automatisation avant
   validation complète. Les préférences sont partagées avec la base existante.
6. Ajouter les déclencheurs horaires au seul raccourci après validation manuelle,
   tester en arrière-plan avec iPhone verrouillé. La distribution d'un raccourci
   contenant tous ses déclencheurs activables reste à tester sur un second iPhone.
   Aucune automatisation n'est créée par H+ lui-même.

## Contrat HTTP
Base HTTPS de la Preview, /api/calendar/iphone-sync.
- GET (session H+) : connexion, période vérifiée, nombre, heure, état, jamais de secret.
- POST (session H+) : retourne code et expiresAt une seule fois.
- POST /pair : {"code":"hp-pair...."} ; retourne {"token":"hp-sync....","connected":true}.
- POST /snapshot : Authorization: Bearer <token> ; JSON strict :
  capturedAt, from, to (ISO 8601 avec fuseau), count (nombre de lignes avant
  déduplication), intervals (texte : une ligne début|fin par événement,
  sauts de ligne réels), complete (true).
  La fenêtre part du début de journée et couvre 30 jours; inclure les événements
  chevauchant la fenêtre, sans limite. Le serveur borne à 2 000 événements et
  300 ko. Les rendez-vous d'identique durée et horaires ne sont représentés qu'une fois.
  Les dates avec fuseau sont normalisées UTC. Tous les intervalles sont traités
  comme occupés dans ce prototype; pas de lecture du statut libre/occupé natif.
  Les journées entières sont représentées par leurs dates et horaires, pas par
  un indicateur all-day séparé.
- DELETE (session H+) : révoque le jeton et efface uniquement les créneaux de cette
  passerelle stockés dans H+, jamais les événements d'un calendrier externe.
- Réassociation : génère un nouveau code, révoque l'ancien jeton à l'association
  réussie. En cas de perte du fichier / erreur 401, réassocier et renouveler le fichier.
  Un seul iPhone/source professionnelle par compte H+ dans cette V0.

## Stockage et protections
Aucune migration : nouvelle ligne isolée calendar_sources, provider=manual,
metadata.adapter=iphone-busy-v1, sync_mode=read; identifiant dérivé par HMAC de
l'utilisateur et d'une clé serveur stable (CALENDAR_CREDENTIAL_KEY ou service-role
Supabase déjà configurée). Ne jamais changer cette clé sans plan de rotation.
Le code temporaire et le jeton longue durée sont stockés sous forme de SHA-256,
256 bits d'aléa, scope par source. Aucun jeton en clair stocké ni envoyé par la
liste des calendriers, et aucun droit de lire des données avec le jeton iPhone.
Mise à jour atomique d'une photographie JSON, protection CAS contre les requêtes
concurrentes, rejet des requêtes plus anciennes. Pas d'écriture dans calendar_events.
Lecture vide initiale ou disparition anormale de créneaux : deux observations
identiques à au moins cinq minutes, données précédentes maintenues dans l'intervalle.
Aucune exposition des titres/notes; absence de lecture récente (> 2h, même la nuit)
ou période non couverte = avertissement, pas de disponibilité garantie. Le serveur
ne peut pas prouver que le téléphone a lu le bon agenda : test utilisateur nécessaire.
L'ancienne interface avancée ne lit pas cette photographie; seul le nouvel Agenda
Workspace (vue, conflits, assistant) est concerné à ce stade. Une base Supabase
partagée peut faire apparaître la nouvelle source manual dans d'anciennes listes
de sources, sans modifier les rendez-vous existants.

## Déploiement & limites
- Branche agenda-intelligent-preview uniquement, PR brouillon, aucun merge main.
- Aucun cron, SW, VAPID, migration ni écriture de base lors du déploiement.
- Si Vercel protège la Preview par authentification, un appel depuis Raccourcis
  peut être refusé avant les contrôles H+. Ne jamais distribuer un secret Vercel
  ni désactiver globalement la protection : définir une voie de test autorisée.
- Après validation réelle du raccourci, le partager via un lien iCloud Apple,
  sans configuration ni secret personnel; configurer NEXT_PUBLIC_HPLUS_CALENDAR_SHORTCUT_URL
  avec ce lien universel. Le parcours de test actuel fournit un prompt, pas un
  installateur commercial prêt à l'emploi.
- Pour toute commercialisation : tests réels sur plusieurs versions iOS,
  révocation, confidentialité, résistance aux volumes et abuse/rate limiting,
  maintenance des liens, authentification de la Preview et validation UX.
- Refonte visuelle complète et catégorisation IA avancée prévues séparément.
