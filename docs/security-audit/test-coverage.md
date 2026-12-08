# Couverture fonctionnelle et vérifications

## Résumé mesuré

- Document OpenAPI interrogé localement : **80 chemins** à la date du contrôle.
- Routes Web explicites : six pages nommées et un catch-all vers l’espace de travail.
- Tests réussis au dernier relevé complet : **125 Vitest + 24 Electron + 1 backend Player + 27 Flutter = 177**.
- Aucune couverture de lignes/branches n’a été mesurée ; aucun pourcentage de couverture de code n’est publié.

Le nombre de chemins OpenAPI n’équivaut pas au nombre d’endpoints testés. Certaines routes ont plusieurs méthodes ou paramètres, et la couverture n’a pas été rapportée individuellement par route.

## Composants couverts

| Composant / fonctionnalité | Preuve disponible | État |
|---|---|---|
| API et modules serveur | 125 tests répartis sur 19 fichiers Vitest | Passé, couverture par endpoint non exhaustive |
| Sécurité bootstrap | Tests unitaires/API loopback et secret | Scénario ciblé couvert |
| Auth et sessions | Tests API existants, dont une matrice viewer/operator sur les domaines sensibles | Partiel : pas de matrice complète par rôle/session/instance |
| Multi-instance | Tests ciblés de changement d’instance, d’appartenance et de réutilisation d’identifiants entre instances | Partiel : pas de campagne systématique d’IDOR sur les 80 chemins |
| OIDC | Fournisseur local simulé : state, nonce, PKCE, rôle, issuer, audience, expiration et signature invalide | Passé pour les cas couverts ; aucun fournisseur externe ni application empaquetée |
| Electron Admin/Player | 24 tests Node | Passé pour les comportements couverts ; pas de parcours GUI complet |
| Player backend local | 1 test Node | Origine/CORS ciblés |
| Flutter Manager | 27 tests, analyse sans problèmes | Passé pour tests unitaires/widget présents |
| Build et compilation | Typecheck, build racine, renderer et Player | Passé |
| Développement local | API `/api/health` et `/api/readiness`; Player et renderer HTTP 200 | Passé après redémarrage |
| CI/release | Parseur YAML local | Syntaxe passée ; aucun run CI |
| Dépendances | npm racine et pnpm Player | Risque modéré racine ; Player propre selon audit |

## Scénarios et interfaces hors couverture complète

- Authentification anonyme, utilisateur authentifié sans droit, rôle autorisé, session expirée et jeton invalide croisés avec **chaque** route sensible.
- Accès horizontal entre utilisateurs et instances sur toutes les opérations CRUD.
- Parcours OIDC contre un fournisseur externe de test et URI de retour dans l’application empaquetée.
- Tous les formulaires, contrôles, erreurs réseau, navigations et rôles de l’interface par navigateur automatisé.
- Upload/import d’archives/médias malformés, limites de taille, MIME, traversal, décompression et accès direct aux blobs.
- WebSocket/streaming legacy, relay, rapports sortants SMTP et mises à jour avec services externes.
- CORS/CSRF et protections par navigateur de façon multi-origine interactive.
- Builds natifs Windows/Linux, installations propres multi-OS, appareils Android/iOS physiques et capacités du Player natif.
- Sauvegarde/restauration, rollback de migration et interruption pendant des écritures.
- Test de charge, stress, course/concurrence ou fuzzing.

## Portée de la validation du démarrage

Trois serveurs de développement ont été redémarrés sur `127.0.0.1` et des ports isolés. L’API a renvoyé une réponse de santé positive et une réponse readiness avec base de données et stockage prêts ; le Player Web et le renderer Electron ont renvoyé HTTP 200. Ce smoke test ne vérifie pas les parcours authentifiés, les fonctions interactives ni le démarrage des binaires installés.
