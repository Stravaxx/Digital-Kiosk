# Inventaire et surfaces d’attaque

## Méthode et limites de l’inventaire

Inventaire établi à partir des manifestes, de l’arborescence connue, des modules serveur et du document `/api/openapi.json` servi par l’instance locale de développement. Le document OpenAPI présentait **80 chemins** lors du relevé. Les méthodes `HEAD` sont notamment ajoutées aux routes `GET` par le serveur.

Ce relevé rapproche les principaux composants et familles de routes. Il ne constitue pas une preuve de couverture individuelle de chaque endpoint, de chaque permission ou de chaque parcours utilisateur.

## Stack observée

| Composant | Technologie observée | Rôle |
|---|---|---|
| Administration Web | React, TypeScript, Vite, React Router | Interface d’administration V2 |
| API | Node.js, TypeScript, Fastify, TypeORM, SQLite | Authentification, permissions, configuration, gestion du contenu et opérations |
| Contrats partagés | paquet JavaScript/TypeScript dans `packages/contracts/` | Contrats communs Player/API |
| Electron | processus principal/preload Node.js et renderer React/Vite | Shell Admin et shell Player |
| Player Web | React, TypeScript, Vite | Affichage de contenus et lecture |
| Player backend local | Node.js | API locale du Player |
| Player mobile | Capacitor, Android et iOS | Adaptation native du Player |
| Manager | Flutter/Dart | Application compagnon mobile/desktop |
| Livraison | npm/package-lock racine, pnpm-lock Player, GitHub Actions | Installation, tests, builds et release |

L’environnement local utilisé pour les vérifications était macOS avec Node.js 26.6.0 et npm 11.18.0. Les workflows ciblent Node.js 22. Les versions natives supportées doivent être confirmées sur les runners et appareils concernés.

## Arborescence fonctionnelle

- `server/` : serveur Fastify, sécurité, modules API, base de données, migrations et scripts de migration/import.
- `src/` : interface Web d’administration.
- `packages/contracts/` : contrats partagés.
- `clients/player/` : Player Web, backend local et projets Capacitor.
- `clients/flutter-manager/` : application Flutter Manager.
- `clients/Manager/` : processus principal, preload, renderer Admin, shell Player, modules de sécurité et tests Node.
- `tests/` : suites Vitest serveur/API et contrats.
- `scripts/` : démarrage, préparation de bundles, CLI et outils de build.
- `docs/` et `specs/` : documentation de déploiement et roadmap.
- `.github/workflows/ci.yml`, `.github/workflows/release.yml` : pipelines CI et release.

## Pages et API

### Routes Web déclarées

Le routeur principal expose les routes explicites `/login`, `/reset-password`, `/setup`, `/auth/error`, `/session-expired` et `/not-found`, puis un catch-all vers l’espace de travail. Les vues internes de l’espace de travail ne sont pas toutes des routes URL distinctes.

### Familles d’API constatées

Le document OpenAPI local recense les familles suivantes :

- Santé, disponibilité et description : `/api/health`, `/api/readiness`, `/api/openapi.json`.
- Authentification : status, session, bootstrap, login/logout, OIDC/callback, CSRF, profil, instances, utilisateurs, rôles, groupes, permissions, API keys et réinitialisation du mot de passe.
- Écrans et Player : inventaire, pairing, autorisation/bootstrap/context, rotation de jeton, heartbeat, diagnostic, commandes et relay.
- Contenu : layouts, playlists, templates, assets/import/blob et stockage/cache.
- Calendrier : rooms, meetings et métriques d’usage.
- Mobile : demandes de connexion, approbation, status, exchange, rotation, sessions et révocation.
- Opérations : settings, logs, audit, activity, alerts, monitoring, rapports, SLA, maintenance, téléchargements et mises à jour.
- Compatibilité : anciennes routes de synchronisation/pairing encore recensées comme retirées ou legacy.

Le document OpenAPI servi à l’exécution est la référence pour la liste complète des chemins à une version donnée. Les handlers générés, routes conditionnelles et chemins non inclus dans OpenAPI ne sont pas certifiés par le seul comptage de 80.

## Données et stockage

Les zones sensibles identifiées par les modules et tests comprennent :

- utilisateurs, sessions, permissions, rôles/groupes et sélections d’instance ;
- secrets/API credentials et jetons de session mobile/Player ;
- écrans, demandes de pairing, commandes et états de connexion ;
- layouts, playlists, événements/meetings, assets et fichiers médias ;
- paramètres de service, journaux, historique d’audit et données de monitoring ;
- migrations, sauvegardes/restaurations et données importées.

La configuration standard et les tests s’appuient sur SQLite via TypeORM. Les assets et médias sont servis depuis le stockage de l’application. Les procédures de restauration et les cas d’erreur partielle n’ont pas été exécutés dans un environnement isolé pendant cette passe.

## Frontières de confiance et flux

1. **Navigateur → API** : données de formulaires, identifiants, cookies/session, CSRF et paramètres de requêtes traversent la frontière Web/API.
2. **Renderer Electron → processus principal** : messages IPC et URLs de navigation ; le processus principal détient les secrets et doit valider le renderer appelant.
3. **Processus principal → API locale** : appels de supervision sur loopback ; le jeton DesktopMonitor est gardé côté processus principal et limité aux routes de lecture dédiées.
4. **Player → API** : identité de l’écran, pairing, jetons, contenus, heartbeat, commandes et médias.
5. **Manager Flutter → API** : profils serveur HTTP/HTTPS, pairing et credentials protégés côté client. Android exige HTTPS et désactive le cleartext au niveau natif; HTTP reste possible sur les clients desktop pour des hôtes locaux/privés après consentement, sans chiffrement. La révocation est gérée côté serveur.
6. **API → SQLite et système de fichiers** : changements persistants, migrations, médias, journaux et sauvegardes.
7. **API/clients → services externes configurés** : OIDC, SMTP et distribution/mise à jour selon la configuration. Ces dépendances n’ont pas été jointes à des services externes durant les vérifications locales.

## Authentification et autorisation présentes

- Authentification locale et intégration OIDC sont présentes.
- Sessions, CSRF, permissions serveur, rôles/groupes et sélection d’instance sont présents.
- Des credentials distincts existent pour les flux Player et Manager.
- Le bootstrap administrateur est séparé du login normal.
- Le shell Electron Admin dispose d’un chemin de supervision locale dédié.

La présence de ces contrôles ne prouve pas que toutes les routes vérifient uniformément les autorisations. La matrice complète endpoint × rôle × instance demeure à exécuter.

## Dépendances, processus et CI/CD

- Les dépendances racine sont verrouillées par `package-lock.json`.
- Le Player utilise `pnpm-lock.yaml`.
- Les workflows CI/release installent les dépendances, exécutent des audits au seuil HIGH et exécutent les suites prévues.
- Les deux fichiers YAML ont été analysés localement ; aucun run GitHub Actions n’a été déclenché dans cette passe.
- Les commandes npm disponibles incluent les serveurs dev, builds, tests, migration et opérations de base de données. Aucune migration destructive n’a été exécutée.

## Fichiers de secrets suivis

La commande `git ls-files` appliquée aux motifs `.env*`, `*.pem`, `*.key`, `*.p12` et `*.pfx` n’a retourné aucun fichier suivi. Ce contrôle ciblé ne remplace pas un scanner de secrets sur le contenu du dépôt et l’historique Git.
