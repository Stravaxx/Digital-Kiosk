# Guide développeur

Ce guide décrit l'organisation du dépôt courant, les commandes de développement
et les limites de validation. Le backend actif est Fastify/TypeORM sous
`server/`; les anciens fichiers de données V1 et les notes d'audit ne sont pas
le contrat d'exécution. Pour les méthodes, permissions et exemples des routes,
voir la [référence API](../reference/api).

## Architecture du dépôt

| Chemin | Responsabilité |
| --- | --- |
| `src/` | Application d'administration React/Vite, pages, composants et appels API. |
| `server/app.ts` | Assemblage Fastify : plugins HTTP, CORS/Origin, limites de débit, erreurs, santé, routes et montage frontend. |
| `server/modules/` | Routes et logique par domaine : auth, contenu, calendrier/salles, assets, Player, opérations/rapports, mobile et compatibilité. |
| `server/security/` | Sessions, permissions, CSRF, tokens, chiffrement et erreurs métier. |
| `server/db/` | Entités TypeORM, migrations, connexion, snapshot et import V1. |
| `packages/contracts/` | Schémas Zod et types partagés entre clients et serveur. |
| `clients/player/` | Player Web V2 autonome, backend local et runners Capacitor. |
| `clients/flutter-manager/` | Application compagnon Flutter et ses runners. |
| `clients/Manager/` | Shell Electron admin et Player, preload et configuration de packaging. |
| `scripts/` | Démarrage, imports, maintenance, packaging et wrappers Flutter. |
| `tests/` | Tests frontend, API/serveur, Player, Electron et localisation. |
| `docs/` | Guides français/anglais, manuel utilisateur, architecture et référence API. |
| `database/`, `storage/` | Sources historiques conservées pour l'import V1; ne sont pas la base V2 active. |

La base SQLite V2 et les médias sont stockés sous `data/` en développement.
Ne supprimez pas de répertoire de données runtime pour résoudre un problème
de build. Les fichiers générés (`node_modules/`, `dist/`, `.dart_tool/`) sont
distincts des sources.

## Prérequis et démarrage local

Prérequis de la racine : Node.js 22 ou supérieur et npm 10 ou supérieur. Git
est nécessaire pour cloner. Les builds Flutter requièrent Flutter 3.44.8 et
les SDK de la plateforme cible; Android nécessite JDK 17+ et Android SDK 36,
iOS nécessite Xcode/CocoaPods.

```bash
npm ci
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run dev
```

Le panneau et l'API partagent `http://127.0.0.1:4173` par défaut. L'assistant
du premier démarrage crée le premier compte administrateur après configuration
de l'instance. Le Player autonome se lance séparément :

```bash
npm run player:dev
```

Le serveur de développement sert l'application sur `PORT` (défaut 4173) et
utilise un port Vite HMR additionnel. Pour écouter sur le réseau local, utiliser
`npm run dev:ip` après avoir vérifié le pare-feu et l'exposition voulue.
N'exposez pas un serveur de développement sur un réseau non fiable.

### Base et données

`DB_DRIVER` vaut `sqlite` par défaut; `DATABASE_URL` est requis pour
PostgreSQL, MySQL ou MariaDB. `DK_DATA_DIR` surcharge le répertoire data
(défaut `./data` en développement et répertoire système utilisateur en
production). `DK_IMPORTS_DIR` surcharge l'emplacement des médias imports.
Les migrations explicites sont exécutées au démarrage; `DB_SYNCHRONIZE=true`
est refusé en production. Sauvegarder la base et les médias ensemble avant une
migration ou restauration.

Variables de production à examiner dans `server/config.ts` :
`NODE_ENV`, `HOST`, `PORT`, `PUBLIC_ORIGIN`, `DB_DRIVER`, `DATABASE_URL`,
`DK_DATA_DIR`, `DK_IMPORTS_DIR`, `SESSION_SECRET`, `BOOTSTRAP_SECRET`,
`TOKEN_PEPPER`, `CSRF_SECRET`, `COOKIE_SECURE`, `TRUSTED_ORIGINS`,
`TRUST_PROXY`, `MAX_UPLOAD_BYTES`, `STORAGE_QUOTA_BYTES` et
`SESSION_TTL_MINUTES`. Les clés de signature/réinitialisation, OIDC et update
sont optionnelles ou conditionnelles; voir le
[guide de déploiement](deployment) et la [configuration OIDC](oidc-configuration).
Les valeurs de secret de développement ne doivent jamais être réutilisées en
production.

## Commandes utiles

| Besoin | Commande |
| --- | --- |
| Panel + API de développement | `npm run dev` |
| Build web et vérification TypeScript serveur | `npm run build` |
| Démarrage Node avec migrations | `npm run start` |
| Tests unitaires/intégration Vitest | `npm test` |
| Vérification des contrats API | `npm run api:verify` |
| Lister les commandes groupées | `npm run commands` |
| Vérifier migrations | `npm run commands -- database status` |
| Backup / restauration V2 | `npm run commands -- database backup` / `npm run commands -- database restore` |
| Prévisualiser import V1 | `npm run commands -- database import-v1 --dry-run` |
| Panel Electron | `npm run desktop` |
| Player web / Player backend local | `npm run player:dev` / `npm run player:backend` |
| Tests Player/Electron Node | `npm run test:electron` |
| Flutter analyse/tests | `cd clients/flutter-manager && flutter analyze && flutter test` |
| Documentation VitePress | `npm run docs:dev`, `npm run docs:build` |
| API TypeDoc partagée | `npm run docs:api` |
| Validation locales | `npm run i18n:validate` |

Pour migrer les anciennes réservations, l’import V1 accepte le fichier JSON
historique (`ds.localEvents`) et/ou la base SQLite (`LocalCalendarEvent`). Faites
d’abord un backup V2 et lancez une prévisualisation sans écriture :

```bash
npm run commands -- database import-v1 \
  --source /chemin/vers/system-db.json \
  --sqlite-source /chemin/vers/digital-signage.sqlite \
  --assets-dir /chemin/vers/storage/assets \
  --dry-run
```

La source SQLite peut être utilisée seule en omettant `--source`. Après contrôle
des compteurs, relancez la même commande sans `--dry-run` pour importer. Les
réservations sont reliées aux salles importées, les annulations sont conservées
et l’import est idempotent. Sauvegardez la base et les médias avant toute
exécution réelle.

Les scripts `package:*` construisent les shells Electron pour la plateforme
ciblée. Les builds iOS/macOS et installateurs Windows ont des exigences de
signature/SDK décrites dans le guide d'[installation](installation).

## Sessions, droits et conventions API

L'API utilise cookie de session HttpOnly `dk_session` pour le panneau; les
mutations de session exigent un `X-CSRF-Token`. Les credentials mobiles portent des scopes limités. Le Player s’authentifie avec
`Authorization: Device …`. Les permissions sont attachées aux membres par
instance, avec héritage des rôles et groupes. Ne pas documenter un header
`X-API-Key` générique : ce n'est pas le protocole actif.

Les appels côté frontend doivent vérifier le statut HTTP avant de lire la
réponse et préserver `requestId` pour diagnostiquer une erreur. Ne jamais
journaliser les mots de passe, cookies, CSRF, PIN, nonce, preuve de pairing,
token mobile ou token Device. Les fichiers média doivent être uploadés vers
`/api/assets` en multipart dans le champ `files`; le serveur applique une
détection de type réelle, une limite de taille et un quota.

## Workflow de changement

1. Confirmer le contrat dans `packages/contracts/` et le handler serveur.
2. Mettre à jour les appels frontend/clients concernés et les guides de manuel
   si un comportement utilisateur change.
3. Ajouter ou adapter des tests sous `tests/`; les tests API doivent couvrir
   permissions, CSRF, validation et réponse d'erreur.
4. Lancer les tests ciblés, puis `npm run build` pour les changements
   TypeScript; exécuter `npm run docs:build` pour les modifications docs.
5. Pour les migrations, vérifier sur une copie de données et préparer le plan
   de sauvegarde/restauration avant d'opérer sur une installation réelle.

Le workflow Spec Kit est disponible sous `.specify/` et
`.github/skills/speckit-*`. Il organise la planification de nouvelles
fonctionnalités, mais une tâche planifiée ou non cochée ne doit pas être
présentée comme livrée.

## Dépannage développeur

| Symptôme | Vérification |
| --- | --- |
| `npm ci` échoue | Vérifier Node 22+, npm 10+, le lockfile et l'accès réseau au registre; ne pas mélanger `npm install` et `npm ci` sans raison. |
| Port déjà utilisé | Définir `PORT` sur un port libre; vérifier que le Player et le serveur ne se disputent pas un port. |
| Erreur de configuration `DATABASE_URL` | Non-SQLite requiert `DB_DRIVER` valide et une URL accessible. |
| `SESSION_SECRET` / secret requis en production | Fournir des secrets aléatoires de 32 caractères minimum; ne jamais activer les valeurs de développement en prod. |
| Login fonctionne mais mutation répond 403 | Obtenir un nouveau token via `/api/auth/csrf`/login et envoyer `X-CSRF-Token`; vérifier Origin et permission active. |
| Upload rejeté ou quota atteint | Contrôler type MIME détecté, limites de l'instance, espace disque et endpoint `/api/storage/policy`. |
| Player ne s'enrôle pas | Vérifier heure/URL serveur, génération du ticket et échéance; l'admin doit approuver le PIN dans Screens. |
| Documentation invalide | Lancer `npm run docs:build`; corriger liens VitePress cassés et code fencing. |

Voir le [guide de dépannage utilisateur](troubleshooting) pour les étapes
complètes des problèmes d'exploitation.
