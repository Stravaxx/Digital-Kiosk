# Audit de sécurité — Digital Kiosk

**Dernière clôture de l’audit :** 25 novembre 2026. Le rapport détaillé et la
matrice de couverture à jour sont dans [`security/audit/REPORT.md`](../../security/audit/REPORT.md)
et [`security/audit/coverage.md`](../../security/audit/coverage.md). Les résultats
historiques ci-dessous décrivent les passes antérieures et ne remplacent pas
cette matrice.

**Date des vérifications locales :** 18 octobre 2026  
**Périmètre :** dépôt `Stravaxx/Digital-Kiosk`, contrôles locaux et environnements de développement sur macOS.

> **Mise à jour :** les avis `glob` et `minimatch` sont corrigés. TypeDoc est
> patché pour fonctionner avec `minimatch@11.0.1`; les audits npm complet et
> production ne rapportent aucune vulnérabilité connue. Voir les détails et
> validations dans [les résultats](./security-findings.md).

## Résumé

Trois vulnérabilités de gravité élevée ont été corrigées : l’autorisation du bootstrap administrateur en production, les navigations/accès IPC sensibles des fenêtres Electron et la vérification de signature des jetons d’identité OIDC. Des tests de non-régression ciblés couvrent les chemins corrigés.

Les premiers contrôles avaient relevé un risque modéré dans `sprintf-js` et compté 7 occurrences dans npm. `sprintf-js@1.1.3` reste dans l’arbre transitif, mais l’avis n’est plus retourné par le contrôle npm courant ; ce signalement historique est à revalider. Les avis `glob`/`minimatch` ont été corrigés pour les dépendances d’exécution ; un avis modéré `minimatch` reste dans l’arbre de développement TypeDoc.

**Conclusion : l’application n’est pas certifiée prête pour la production.** Les parcours authentifiés complets, les scans dynamiques, le fuzzing, les tests sur appareils physiques, les scanners de secrets/configuration et l’exécution réelle des workflows CI/CD ne sont pas couverts par les preuves locales disponibles. Voir [risques résiduels](./residual-risks.md).

## Résultats observés lors de l’audit initial

| Contrôle | Résultat |
|---|---|
| Vitest racine | 125/125 tests réussis, 19 fichiers |
| Tests Electron | 24/24 réussis |
| Tests backend Player | 1/1 réussi |
| Flutter analyse et tests | analyse sans problème ; 27/27 tests réussis |
| Typecheck et builds | typecheck, web/API, renderer Electron et Player réussis |
| Démarrage local | API `health` et `readiness` prêts ; Player et renderer Electron HTTP 200 |
| Dépendances npm racine | 7 occurrences modérées, 0 élevée, 0 critique |
| Dépendances Player | aucune vulnérabilité connue signalée |
| Workflows GitHub Actions | les deux fichiers YAML analysés syntaxiquement ; workflows non exécutés sur GitHub |

Les commandes reproductibles et le détail des statuts figurent dans [plan de test](./test-plan.md) et [couverture](./test-coverage.md). Les résultats structurés sont dans [validation-results.json](./validation-results.json).

### Contrôles de dépendances — 7 novembre 2026

| Contrôle | Résultat |
|---|---|
| `npm audit --omit=dev --audit-level=moderate` | 0 vulnérabilité connue |
| `npm audit --audit-level=moderate` | 0 vulnérabilité connue |
| Audit pnpm du Player | 0 vulnérabilité connue |
| Test Vitest après mise à jour des dépendances | 278 tests réussis |
| Tests Electron et backend Player | 44 tests réussis |
| TypeScript et builds Admin/API/Player | réussis |
| `pnpm install --frozen-lockfile` Player | réussi |

Le correctif TypeORM utilise `glob@14.0.2` via un override limité à TypeORM ;
les exports CommonJS `glob.sync` requis ont été vérifiés et les suites API,
migrations et tests complètes passent. `@fastify/static` a été mis à jour vers
10.1.10. Les consommateurs utilisent `minimatch@11.0.1`. TypeDoc 0.28.20
est patché avec `patch-package` pour remplacer son appel à `matchOne` par
l’API publique de correspondance partielle ; les commandes `docs:api` et
`docs:build` appliquent le patch avant génération. Pour le Player, Capacitor
CLI 8.6.0 et les overrides `rimraf@6.1.4`, `glob@14.0.3` et
`minimatch@11.0.1` avaient été verrouillés et l’installation reproductible
avait réussi.

## Findings

| ID | Sévérité | État | Résumé |
|---|---|---|---|
| DK-SEC-001 | HIGH | Corrigé | Le bootstrap pouvait faire confiance au pair loopback en production, notamment derrière un proxy local. |
| DK-SEC-002 | HIGH | Corrigé | Les fenêtres Electron n’appliquaient pas une politique suffisante aux navigations externes et à la remise du secret de bootstrap à l’IPC. |
| DK-SEC-003 | HIGH | Corrigé | La signature cryptographique des jetons d’identité OIDC n’était pas vérifiée avant l’utilisation de leurs claims. |
| DK-DEP-001 | MODERATE | Historique à revalider | `sprintf-js` reste dans l’arbre mais l’avis initial n’est plus retourné par `npm audit`. |
| DK-DEP-002 | MODERATE | Corrigé et vérifié | Versions `glob` corrigées dans les dépendances npm et Player. |
| DK-DEP-003 | MODERATE | Corrigé et vérifié | Versions corrigées dans le runtime, TypeDoc et Player. |

Les causes, conditions, preuves et mesures correctives sont détaillées dans [security-findings.md](./security-findings.md).

## Commandes de vérification

Depuis la racine du dépôt :

```sh
npm test
npm run test:electron
npm run test:player:backend
npm run typecheck
npm run build
npm run electron:renderer:build
npm run player:build
npm audit --audit-level=high
npm exec --yes --package=pnpm@9.15.9 -- pnpm --dir clients/player audit --audit-level high
```

Pour Flutter :

```sh
cd clients/flutter-manager
flutter analyze
flutter test
```

Les smoke tests de développement sont limités à des services loopback isolés. Les URL/ports et réponses constatées sont consignés dans [test-coverage.md](./test-coverage.md).

## Limites d’interprétation

- Les tests passants ne démontrent pas l’absence de vulnérabilités.
- Le document OpenAPI a exposé 80 chemins au moment du relevé ; ce décompte n’est pas une preuve que tous les rôles, méthodes, paramètres et effets de bord ont été testés.
- Aucun pourcentage de couverture de code n’a été généré.
- Les résultats locaux YAML ne prouvent pas le fonctionnement des runners GitHub Actions.
- Les audits de dépendances ne couvrent pas les risques d’exécution ou de configuration.
- Les secrets, données et comptes de production n’ont pas été utilisés.
