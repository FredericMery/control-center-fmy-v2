# H+ iOS Test – Calendrier de l’iPhone

Projet Xcode iOS 17+ à côté de l'application web. Il affiche la Preview existante de H+ dans une WKWebView et fournit un pont EventKit strictement limité à cette origine HTTPS, à la page d'agenda et à la frame principale. Il ne contient pas de clés, de certificat, de profil de signature ni de compte utilisateur.

## Ouvrir sur le Mac (dans un checkout de agenda-intelligent-preview)

1. Installer/ouvrir Xcode (App Store), puis ouvrir HPlusPreview.xcodeproj.
2. Sélectionner la cible HPlusPreview → Signing & Capabilities → Automatically manage signing → choisir son propre Team Apple. Si le bundle com.fmy.hplus.preview n'est pas disponible, choisir un identifiant unique.
3. Brancher l'iPhone, sélectionner cet appareil comme destination, suivre les demandes de confiance et Mode développeur si iOS les affiche, puis cliquer ▶ Run.
4. Apparaît sous le nom H+ iOS Test, séparé du raccourci PWA H+. Connexion habituelle H+. Dans Agenda, toucher Autoriser Calendrier, puis autoriser l'accès complet dans la fenêtre iOS.
5. Le calendrier de destination est le calendrier par défaut d'iOS (il est lu à chaque consultation). Tous les calendriers EventKit disponibles sont consultés ensemble. Les vues peuvent être filtrées dans les paramètres. Aucun compte Outlook/Google séparé n'est requis en mode iPhone.

Xcode est indispensable à la compilation et à la signature. Le projet Swift n'a pas été compilé dans l'environnement Linux. Une installation par compte personnel est possible selon les contraintes du compte et de la signature Apple; une distribution durable (TestFlight/App Store) est une étape distincte. La Preview Vercel doit être accessible dans la nouvelle WebView (sa session est séparée de Safari). Si une protection Vercel bloque la connexion, la traiter explicitement sans intégrer de secret de contournement dans l'app.

## Vérifications physiques indispensables

- Autoriser/refuser l'accès Calendrier et vérifier qu'en cas de refus aucune lecture locale ne s'effectue.
- Affichage de plusieurs calendriers de comptes différents, y compris les abonnements en lecture seule.
- Créer « Test H+ iOS » via +, vérifier la destination par défaut dans Calendrier, modifier dans H+, puis dans Calendrier, revenir dans H+ et actualiser.
- Supprimer uniquement le rendez-vous de test. Vérifier la confirmation native et le refus de modifier les invitations, séries ou journées entières.
- Modifier le calendrier par défaut dans les réglages iOS, puis vérifier que H+ suit ce choix sans reconnecter de fournisseur.
- Interroger l'assistant avec les événements locaux; seuls la question et le fuseau (plus le contexte de compte nécessaire) sont envoyés à l'API d'interprétation, pas les événements EventKit. Calcul et sélection des résultats dans la WebView. Pas de synchronisation serveur des événements locaux.
- Le code web classique et ses connecteurs restent opérationnels pour les autres utilisateurs. Les réglages de mode natif sont locaux au compte H+ dans cet appareil.
- Les confirmations natives sont volontaires pour éviter des écritures indésirables. Les alertes push/badges natives, authentification OAuth externe dans WebView, arrière-plan et distribution App Store ne sont pas inclus ; la PWA de production reste intacte.

Tests web : node --test tests/agenda-workspace/*.cjs. Compilation iOS sur Mac :
xcodebuild -project ios/HPlusPreview/HPlusPreview.xcodeproj -scheme HPlusPreview -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
