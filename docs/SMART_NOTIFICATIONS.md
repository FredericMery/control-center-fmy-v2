# Notifications intelligentes

- Palette et pictogrammes issus de la palette officielle de chaque module (aucune nouvelle teinte).
- Mode discret (défaut) : contenu générique sur l’écran verrouillé. Mode détaillé : module, titre et message. Les préférences sont stockées dans les métadonnées du compte Supabase Auth en production. En Preview le choix est local et le test ne modifie pas les préférences de production. Aucune migration SQL.
- Le centre conserve la lecture explicite, le compteur exact, un filtre par module et le lien de destination. Les échéances de tâche ouvrent la fiche exacte avec sa catégorie/tâche, y compris si archivée. Les synthèses et événements sans fiche identifiée ouvrent le module ou le centre ; aucun lien fictif.
- Les déclencheurs existants restent inchangés : échéances, résumés, alias e-mail et suivi de réunions. Une émission simultanée est regroupée en une alerte ; les autres modules possèdent leur présentation et leur test, mais pas de nouveau déclencheur métier automatique dans cette version.
- Le système iOS choisit le fond et parfois l’icône des alertes natives ; les accents pastel sont systématiques dans le centre, et les pictogrammes de module sont transmis aux navigateurs qui les acceptent.
- Les notifications English Coach existantes et leurs actions sont conservées.
- Tester sur Preview : Réglages > Notifications, choisir Détaillé et un module, activer l’appareil, envoyer le test, revenir à l’accueil, toucher l’alerte, vérifier la destination puis la pastille et la carte du centre. Le test ouvre un module (pas une fausse fiche), est limité à un/minute et crée une vraie notification de test dans le compte connecté.
- En mode discret vérifier qu’aucun détail ne s’affiche. Avant prod, vérifier configuration VAPID et CRON_SECRET. L’app installée doit être autorisée pour les push.
