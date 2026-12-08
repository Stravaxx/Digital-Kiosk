# Résultats de sécurité

## Synthèse

- Vulnérabilités applicatives HIGH confirmées : **3 corrigées**, dont une lacune OIDC découverte et corrigée pendant cette passe.
- Vulnérabilités CRITICAL : **aucune identifiée dans les contrôles réalisés**, ce qui ne prouve pas leur absence.
- Vulnérabilités HIGH restantes : **aucune connue** après les changements vérifiés.
- Résultat historique du 18 octobre : **1 avis modéré** associé à `sprintf-js`, comptabilisé dans 7 occurrences npm.
- Recontrôle du 7 novembre : les avis modérés `glob` et `minimatch` ont été corrigés. TypeDoc a été mis à jour en `0.28.20` et patché via `patch-package` pour remplacer son appel à l’API privée `Minimatch.matchOne` par l’API publique de correspondance partielle. Les audits npm complet et production ne signalent aucune vulnérabilité connue.

Le résultat historique `sprintf-js` n’est plus retourné par `npm audit` le 7 novembre, mais sa version transitive reste installée. Ce signalement est à revalider avec le registre et n’est pas marqué comme corrigé.

## DK-SEC-001 — Bootstrap administrateur autorisé par l’adresse loopback

**Sévérité : HIGH — État : corrigé**

- **Composants :** `server/security/bootstrap.ts`, `server/config.ts`, `server/modules/auth/routes.ts`.
- **Cause racine :** l’autorisation du bootstrap pouvait accepter un appel en se fondant uniquement sur l’adresse distante loopback. Avec un proxy local, un client distant pouvait être représenté au serveur par une adresse loopback.
- **Conditions :** installation en production avec l’endpoint de bootstrap disponible derrière un proxy faisant aboutir les requêtes depuis le loopback, sans validation d’un secret côté bootstrap.
- **Impact :** création non autorisée d’un administrateur et compromission de l’instance.
- **Correction :** le loopback n’est plus une autorisation suffisante en production ; le secret de bootstrap est exigé et validé par comparaison en temps constant. La configuration de production exige `BOOTSTRAP_SECRET`.
- **Preuve/non-régression :** `tests/server/bootstrap-security.test.ts` vérifie le refus en production pour un pair `127.0.0.1` sans secret et l’acceptation avec le bon secret ; `tests/server/api.test.ts` couvre le handler API et la configuration. Ces tests rejouent les conditions du scénario après correction ; l’ancien binaire n’a pas été relancé et aucun système de production n’a été attaqué.
- **Validation après correction :** tests concernés inclus dans Vitest (125/125 après la suite complète), typecheck réussi.
- **Risque résiduel :** vérifier la configuration réelle du proxy et la gestion opérationnelle du secret dans chaque déploiement.

## DK-SEC-002 — Navigations et IPC privilégiés Electron insuffisamment cloisonnés

**Sévérité : HIGH — État : corrigé**

- **Composants :** `clients/Manager/navigation-security.cjs`, `clients/Manager/main.cjs`, `clients/Manager/player-main.cjs`, `clients/Manager/preload.cjs`, `clients/Manager/server-secrets.cjs`.
- **Cause racine :** les fenêtres privilégiées ne bloquaient pas suffisamment les navigations inter-origines/popups ; un chemin IPC exposant le secret de bootstrap n’était pas lié avec assez de restrictions au renderer Admin approuvé.
- **Conditions :** contenu hostile atteint une fenêtre privilégiée, tente une redirection ou une popup, ou invoque l’IPC depuis un renderer non autorisé.
- **Impact :** ouverture de contenu non fiable dans une fenêtre privilégiée ou exposition de secret local.
- **Correction :** garde de navigation d’origine approuvée, refus des popups et redirections externes, ouverture externe HTTP(S) dans le navigateur système, IPC limité au renderer Admin empaqueté sur loopback et génération/migration protégée des secrets persistants.
- **Preuve/non-régression :** `clients/Manager/tests/navigation-security.test.cjs`, `clients/Manager/tests/server-secrets.test.cjs` et `clients/Manager/tests/window-options.test.cjs` couvrent navigations, URLs, IPC, échappement HTML et migration de secrets. La suite ne s’appuie pas sur un renderer hostile réel et ne remplace pas un test interactif de l’application empaquetée.
- **Validation après correction :** `npm run test:electron` (24/24), build du renderer Electron réussi ; la suite Player passe également (1/1).
- **Risque résiduel :** le smoke test interactif complet du binaire empaqueté et les validations sur Windows/Linux restent à faire.

## DK-SEC-003 — Signature du jeton d’identité OIDC non vérifiée

**Sévérité : HIGH — État : corrigé**

- **Composants :** `server/modules/auth/routes.ts`, callback `/api/auth/oidc/callback`.
- **Cause racine :** `openid-client` validait les claims et la structure du jeton d’identité mais, par défaut, reportait le contrôle cryptographique de signature à une vérification application-level séparée. Le callback utilisait les claims avant d’activer ce contrôle.
- **Conditions :** un jeton d’identité non signé par les clés publiées de l’issuer peut être injecté dans la réponse du token endpoint, par exemple après compromission ou substitution de cette réponse.
- **Impact :** usurpation d’identité fédérée et attribution du rôle configuré au sujet frauduleux, jusqu’au rôle administrateur si la configuration le permet.
- **Correction :** activation de `oidc.enableNonRepudiationChecks(provider)` dès l’initialisation du client découvert ; `openid-client` vérifie alors la signature JWS avec le JWKS de l’issuer avant que le callback n’utilise les claims.
- **Preuve/non-régression :** `tests/server/oidc.test.ts` vérifie le rejet d’un jeton signé par une clé inconnue ainsi que des claims invalides (nonce, issuer, audience et expiration), et confirme qu’aucune session n’est créée. Le test d’intégration utilise un issuer HTTP local simulé et une clé RSA éphémère ; aucun fournisseur externe ni système de production n’a été utilisé.
- **Validation après correction :** test OIDC ciblé, suite complète Vitest et typecheck passent.
- **Risque résiduel :** aucun parcours avec fournisseur externe ou application empaquetée n’a été exécuté ; voir `residual-risks.md`.

## DK-DEP-001 — Signalement historique de GHSA-hp3w-g68c-fv3c dans `sprintf-js`

**Sévérité initiale : MODERATE — État : à revalider, non retourné par l’audit npm du 7 novembre**

- **Composant :** dépendance de packaging Electron, non une dépendance d’exécution directe du serveur.
- **Chaîne observée :** `electron-builder@26.15.3` → `app-builder-lib@26.15.3` → `@clients/Manager/get@3.1.0` → `global-agent@3.0.0` → `roarr@2.15.4` → `sprintf-js@1.1.3`.
- **Avis :** [GHSA-hp3w-g68c-fv3c](https://github.com/advisories/GHSA-hp3w-g68c-fv3c), risque de déni de service lié aux spécificateurs de précision non bornés.
- **Détails de l’avis observés dans `npm audit --json` :** plage affectée `<=1.1.3`, CVSS 3.1 **5.3** (`AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L`), CWE-1284.
- **Conditions/impact :** exploitation requiert que le code vulnérable de formatage traite une entrée contrôlée par un attaquant dans le processus concerné. L’exposition concrète du chemin de packaging n’a pas été démontrée ; l’impact observé concerne prioritairement la chaîne de build/package et sa disponibilité.
- **Preuve historique :** `npm audit --audit-level=high` affichait 7 occurrences modérées et aucune élevée/critique ; `npm ls` confirmait la chaîne et la version.
- **Disponibilité du correctif vérifiée :** le registre npm rapporte `sprintf-js` latest `1.1.3`, toujours dans la plage vulnérable ; `electron-builder` et `app-builder-lib` sont déjà à leur version publiée `26.15.3`. Aucun correctif publié compatible n’a été identifié dans les contrôles réalisés.
- **Décision historique :** aucun `npm audit fix` réel ni override non vérifié n’a été appliqué.
- **Revalidation :** le 7 novembre, `npm audit` ne retourne plus cet avis, mais `npm ls` confirme que `sprintf-js@1.1.3` est toujours présent. Ne pas considérer le problème comme corrigé sans vérifier le statut de l’avis auprès du registre.
- **Risque historique :** maintenir le packaging en environnement de confiance et revalider le statut de l’avis.

## Observations non classées comme vulnérabilités confirmées

- La commande `git ls-files` sur les motifs de fichiers `.env*`, PEM, clés et certificats n’a retourné aucun fichier suivi. Ce n’est pas un scan de secrets du contenu ou de l’historique.
- Aucun scanner Gitleaks, Trivy, Semgrep ou OSV-Scanner n’était disponible dans l’environnement local.
- Aucun scan DAST ni test actif sur un service distant/production n’a été effectué.

## Recontrôle et corrections des dépendances — 7 novembre 2026

### DK-DEP-002 — Glob continue une traversée après annulation

**Sévérité : MODERATE — État : corrigé et vérifié**

- **Avis :** [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), versions `glob` 9.0.0 à 14.0.1 ; version corrigée annoncée : 14.0.2.
- **Chaînes observées :** `@fastify/static` → `glob@13.0.6`, `typeorm@0.3.31` → `glob@10.5.0`, et Player `@capacitor/cli` → `rimraf@6.1.3` → `glob@13.0.6`.
- **Condition/impact :** un parcours de fichiers annulé via `AbortSignal` peut continuer son travail. Une exploitation requiert un glob soumis à un motif/arbre de fichiers contrôlé et une annulation utilisée comme limite de ressources ; aucun usage de `glob` par le code applicatif ni motif contrôlé par requête n’a été trouvé lors de la recherche ciblée.
- **Correction :** `@fastify/static` a été mis à jour vers 10.1.10, qui utilise une version corrigée de `glob`. Pour `typeorm@0.3.31`, l’override `glob@14.0.2` est limité à son sous-arbre. L’export `glob.sync` utilisé par TypeORM existe encore dans le paquet corrigé.
- **Validation :** audit npm sans vulnérabilité connue, suite Vitest complète (278 tests), typecheck, build Admin/API et tests Electron réussis.

### DK-DEP-003 — Amplification de motifs minimatch

**Sévérité : MODERATE — État : corrigé et vérifié**

- **Avis :** [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), versions `minimatch` 7.0.0 à 11.0.0 ; version corrigée annoncée : 11.0.1.
- **Chaînes observées :** les dépendances racine, Player et TypeDoc utilisent des versions corrigées de `minimatch`.
- **Condition/impact :** certains motifs spécialement construits peuvent provoquer une consommation excessive de CPU/mémoire si une entrée non fiable est traitée par cette version. Aucun appel direct à `minimatch` dans le code applicatif n’a été trouvé ; l’impact d’exécution reste à établir pour les dépendances consommatrices.
- **Correction :** `@fastify/static`, `app-builder-lib` et TypeORM sont verrouillés sur des dépendances corrigées; le Player verrouille `rimraf@6.1.4`, `glob@14.0.3` et `minimatch@11.0.1`. TypeDoc a été mis à jour en `0.28.20`; le patch conservé dans `patches/typedoc+0.28.20.patch` remplace l’appel à `matchOne` par `mini.match(childPath.join("/"), true)`.
- **Validation :** les audits npm complet, npm production et pnpm Player ne rapportent aucune vulnérabilité. `npm run docs:build` réussit avec huit avertissements TypeDoc non bloquants et applique automatiquement le patch ; une installation actualisée a également été vérifiée.
- **Risque résiduel :** aucune entrée distante contrôlable par un attaquant n’a été identifiée dans le parcours TypeDoc. Le patch est limité au moteur de documentation et devra être réévalué lors de la prochaine mise à jour TypeDoc.

Le contrôle `npm run api:verify` n’a pas pu être interprété comme un résultat de sécurité : aucun serveur ne répondait sur `127.0.0.1:8787`. La matrice route × rôle × instance reste à tester dans un environnement isolé.
