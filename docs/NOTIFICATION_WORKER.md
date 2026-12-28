# Service worker de Control Center

Le service worker racine `public/sw.js` est autonome. Il n'attend aucun script
Workbox ni fichier de compilation Next.js pour s'activer. Son inscription est
déclenchée au démarrage et réessayée explicitement depuis les réglages.
Le scope `/` et les handlers English Coach sont conservés.

Le worker ne sert plus d'ancien précache offline : les pages et les API privées
restent sur le réseau (pas de cache de données personnelles dans le worker).
L'installation PWA, les push et la pastille ne nécessitent pas ce précache.
La nouvelle inscription remplace le worker existant, sans demander de supprimer
l'application ou de déconnecter le compte.

Tests : `npm run test:notification-badge`.
