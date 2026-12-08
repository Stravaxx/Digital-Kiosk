# Correctifs et justification

## DK-SEC-001 — Bootstrap de l’administrateur

- **Fichiers :** `server/security/bootstrap.ts`, `server/config.ts`, `server/modules/auth/routes.ts`, tests serveur, UI d’amorçage et guide de déploiement.
- **Changement :** en production, le pair loopback seul n’autorise plus le bootstrap ; le secret `BOOTSTRAP_SECRET` est requis. La comparaison du secret garde la vérification en temps constant. La configuration de production échoue explicitement si le secret n’est pas défini.
- **Compatibilité :** le flux de bootstrap accepte toujours l’installation locale de développement selon la politique explicite `allowLoopback`; l’API conserve le contrat de route et ajoute la vérification d’accès nécessaire.
- **Validation :** tests de régression, suite Vitest, typecheck et build passants.

## DK-SEC-002 — Navigation/IPC Electron et secrets

- **Fichiers :** `clients/Manager/navigation-security.cjs`, `clients/Manager/main.cjs`, `clients/Manager/player-main.cjs`, `clients/Manager/preload.cjs`, `clients/Manager/server-secrets.cjs`, configurations Electron Builder et tests Electron.
- **Changement :** les navigations principales inter-origines et popups sont refusées ; seules les URLs HTTP(S) sûres peuvent être ouvertes dans le navigateur externe. La remise du secret bootstrap par IPC est limitée à l’Admin empaqueté et à l’origine loopback approuvée. Les secrets persistants sont générés, écrits atomiquement et protégés par permissions POSIX ; les secrets existants sont conservés lors de l’ajout du secret bootstrap.
- **Compatibilité :** le contenu externe n’est pas chargé dans le renderer privilégié ; les liens sûrs utilisent le navigateur système. Les secrets existants ne sont pas renouvelés par cette migration.
- **Validation :** 23 tests Electron réussis ; build du renderer réussi. Un package macOS Admin et la vérification de signature ont également été validés antérieurement pendant cet audit, mais le smoke test interactif de l’application empaquetée reste ouvert.

## DK-DEP-001 — Dépendance Player

- **Fichiers :** `clients/player/package.json`, `clients/player/pnpm-lock.yaml`.
- **Changement :** Vite Player mis à jour en `^8.0.16` et override `source-map-js` à `1.2.2`.
- **Validation :** installation pnpm verrouillée et audit Player sans vulnérabilité connue.

## CI et release

- **Fichiers :** `.github/workflows/ci.yml`, `.github/workflows/release.yml`.
- **Changement :** ajout des audits et tests pertinents ; le job release installe le Player à partir de son lockfile pnpm plutôt que d’appeler `npm ci` sans `package-lock.json` Player.
- **Validation :** les deux fichiers sont du YAML valide et les commandes locales équivalentes passent. Le workflow distant n’a pas été déclenché.

## Pourquoi l’avis MODERATE racine n’a pas été modifié

`npm audit` relie l’avis à la chaîne de packaging Electron. Les essais `npm audit fix --dry-run` et `npm audit fix --force --dry-run` ont annoncé zéro ajout, changement ou suppression, tout en laissant les 7 occurrences modérées. Aucun override arbitraire ni upgrade du packaging sans validation n’a été appliqué. Le risque est donc documenté, pas présenté comme corrigé.

## Pas de changement apporté

Aucun secret, credential ou donnée utilisateur n’a été ajouté aux sources, tests ou rapports. Aucun contrôle de sécurité n’a été désactivé. Aucune migration de production, opération destructive ou modification de configuration distante n’a été exécutée.
