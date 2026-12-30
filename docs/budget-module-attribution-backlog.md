# Budget H+ — ventilation officielle par module (reportée)

À reprendre après validation du coach vocal Agenda. La facture OpenAI officielle est la référence; ne pas redistribuer arbitrairement les coûts historiques sans attribution.

- Créer une clé API distincte pour chaque module, dans le projet OpenAI H+ existant; conserver les secrets uniquement côté serveur dans Vercel.
- Router les appels par module, avec une migration progressive qui préserve les usages existants.
- Associer les identifiants (pas les secrets) des clés aux modules dans le paramétrage du budget, vérifier les capacités actuelles de l’API officielle de coûts et d’usage.
- Distinguer coûts facturés, coûts estimés et résidu non attribuable; conserver le total officiel sans double comptage. Tester par jour et par module, y compris les données anciennes.
- Conserver l’accès au budget réservé au propriétaire. Aucun changement de clé dans cette livraison.
