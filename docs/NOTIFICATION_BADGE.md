# Pastille de notifications sur l'icône (H+)

## Fonctionnement
- Le nombre affiché est le nombre exact de lignes `notifications` du compte connecté où `read = false` (pas le nombre de tâches, de propositions ou de push).
- À l'ouverture, au retour au premier plan, sur les changements temps réel et après une lecture, la pastille est resynchronisée. À zéro ou à la déconnexion, elle disparaît.
- Les nouveaux push généraux transmettent le nombre absolu au service worker. Les anciens push English gardent leurs actions, sans modifier ce compteur. Les lectures effectuées sur un autre appareil fermé ne déclenchent pas de push silencieux : le badge se recale à la prochaine ouverture ou au prochain push.
- Les notifications réelles sont enregistrées avant l'envoi du push. La livraison est best effort. Le mode discret (par défaut) conserve des textes génériques sur l'écran verrouillé ; le mode détaillé est optionnel. Voir SMART_NOTIFICATIONS.md.
- Aucune migration SQL nécessaire. La Preview ne déploie pas de cron et n'enregistre pas l'abonnement de test comme appareil de production. Elle peut partager la base avec la production : un test explicite crée une notification de test non lue sur le compte connecté.

## Configuration et test
1. Vercel : `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` configurées sur l'environnement testé, identiques à celles du service existant.
2. Pour les push des échéances planifiées et résumés, définir `CRON_SECRET` (aléatoire, sécurisé) dans Vercel Production. Vercel inclut ce secret dans le header Authorization des crons. Si absent, les anciens crons peuvent toujours créer les notifications en base, mais aucun push automatique n'est envoyé par un appel non authentifié. Le suivi réunion peut aussi utiliser `REUNION_FOLLOWUP_CRON_SECRET`. Les notifications alias webhook requièrent un token webhook configuré.
3. Installer l'URL Preview sur l'écran d'accueil de l'iPhone et ouvrir l'icône, puis Paramètres > Notifications > Activer sur cet appareil.
4. Autoriser les notifications et les pastilles dans les réglages iOS.
5. Choisir le mode de confidentialité et un module de test, envoyer une notification, revenir sur l'écran d'accueil pendant les 8 secondes d'attente, vérifier la réception, la pastille et le lien vers le module.
6. Ouvrir le centre et marquer le test comme lu. Le nombre diminue ; zéro fait disparaître la pastille. Ne pas effacer d'autres notifications non lues sans le souhaiter.
7. Après validation, installer/ouvrir l'application de production et activer les notifications sur cet appareil. Si la permission existait déjà, l'abonnement est réutilisé.

## Tests automatisés
`npm run test:notification-badge` vérifie le worker (valeur absolue, effacement à zéro, redémarrage, protection contre les messages obsolètes et changement de compte, compatibilité English, navigateur sans API). La livraison réelle nécessite un appareil installé et autorisé.
