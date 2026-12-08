# Plan de test et résultats

## Commandes exécutées

Depuis la racine :

```sh
npm test
npm test -- tests/server/oidc.test.ts
npm run test:electron
npm run test:player:backend
npm run typecheck
npm run build
npm run electron:renderer:build
npm run player:build
npm audit --audit-level=high
npm exec --yes --package=pnpm@9.15.9 -- pnpm --dir clients/player audit --audit-level high
npm run speckit:validate
```

Dans `clients/flutter-manager/` :

```sh
flutter analyze
flutter test
```

Contrôles de lancement locaux : `npm run dev` sur l’API, `npm --prefix clients/player run dev` pour le Player et `npm --prefix electron run dev` pour le renderer Electron, chacun lié à une adresse loopback/port isolé. L’API a répondu sur `/api/health` et `/api/readiness`; les deux UIs ont renvoyé HTTP 200.

Le YAML des workflows a été analysé par le parseur `yaml` local. `git diff --check` a réussi.

## Scénarios couverts

| Zone | Contrôles observés |
|---|---|
| Bootstrap | Pair loopback en production sans secret refusé ; secret valide accepté ; configuration de production exige le secret |
| OIDC | Issuer HTTP local simulé ; state, nonce, PKCE, rôle, issuer/audience/expiration invalides, signature JWS d’une clé inconnue rejetée sans créer de session |
| Electron | Origines de navigation, redirections, popups, URL externes, échappement de contenu, contrôle IPC du secret et migration de secrets |
| Player API local | Refus des origines non approuvées et CORS limité à l’UI |
| API et contrats | Suite Vitest du dépôt, notamment routes, auth, pairing, sessions, opérations et contrats existants |
| Flutter Manager | Analyse statique et tests d’onboarding, pairing, sessions/credentials, URL HTTP/HTTPS, révocation, erreurs et layouts |
| Dépendances | npm racine au seuil HIGH et pnpm Player au seuil HIGH |
| Build | TypeScript, web/API, renderer Electron et Player |
| Démarrage | readiness avec DB/storage prêts et pages locales joignables |

## Statut par catégorie

| Catégorie | Réussis | Échoués | Bloqués / non exécutés | Portée réellement prouvée |
|---|---:|---:|---:|---|
| Tests Vitest racine | 125 | 0 | 0 | 19 fichiers de tests ; catégories unitaires et tests API existants combinés |
| Tests Electron Node | 24 | 0 | 0 | Garde de navigation, secrets, packaging et comportements associés |
| Tests backend Player | 1 | 0 | 0 | Origine/CORS de l’API locale |
| Tests Flutter | 27 | 0 | 0 | Tests unitaires/widget présents sous `clients/flutter-manager/test/` |
| Analyse Flutter | 1 commande | 0 | 0 | `flutter analyze`, aucun problème signalé |
| Typecheck | 1 commande | 0 | 0 | TypeScript client et serveur |
| Builds | 4 commandes | 0 | 0 | Web/API, renderer Electron, Player ; un build racine combine Vite et compilation serveur |
| Smoke dev | 3 processus | 0 | 0 | API health/readiness + deux pages HTTP 200 sur loopback |
| Audit npm racine | 1 commande | 0 erreurs au seuil HIGH | 7 modérées | Le résultat complet reste non propre |
| Audit pnpm Player | 1 commande | 0 | 0 signalé | Aucune vulnérabilité connue signalée |
| YAML / diff whitespace | 3 fichiers/contrôles | 0 | 0 | Syntaxe des deux workflows et `git diff --check` |
| E2E navigateur authentifié | 0 | — | Non exécuté | Pas de parcours réel par rôle ni de vérification exhaustive DOM/réseau |
| DAST / scan API | 0 | — | Non exécuté | Scanners dédiés indisponibles ; pas de cible de test intégrée dédiée |
| Fuzzing fichiers/protocoles | 0 | — | Non exécuté | Pas de corpus ni d’environnement isolé de fuzzing |
| Charge/résilience | 0 | — | Non exécuté | Pas de charge contrôlée, test de panne ou mesure de fuite mémoire |
| Scanner de secrets/configuration/SBOM | 0 | — | Non exécuté | Gitleaks, Trivy, Semgrep et OSV-Scanner indisponibles |
| CI GitHub Actions | 0 runs | — | Non exécuté | YAML local validé ; exécution réelle des jobs non prouvée |
| Appareils physiques / runners natifs | 0 | — | Non exécuté | Android/iOS physiques et runners Windows/Linux non disponibles dans cette passe |

Les compteurs désignent uniquement les tests effectivement exécutés ; aucun test ignoré n’est compté comme réussi. Les builds sont des commandes, pas des cas de test.

## Référence de reproduction des corrections

- Bootstrap : `npm test -- tests/server/bootstrap-security.test.ts tests/server/api.test.ts`
- OIDC : `npm test -- tests/server/oidc.test.ts`
- Electron : `npm run test:electron`
- Player API local : `npm run test:player:backend`

Les tests de régression prouvent le comportement du code corrigé. Aucun test d’exploitation n’a été conduit sur une instance de production ou contre un tiers.
