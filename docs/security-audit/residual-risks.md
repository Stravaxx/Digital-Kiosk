# Risques résiduels et blocages

## Mise à jour du 7 novembre 2026

Les avis `glob` et `minimatch` ont été corrigés. Les audits npm complet et
production ne signalent aucune vulnérabilité connue. TypeDoc 0.28.20 reçoit
un patch `patch-package` qui remplace son appel à l’API privée
`Minimatch.matchOne` ; la génération documentaire passe avec la version
corrigée `minimatch@11.0.1`. L’audit pnpm du Player ne signale également
aucune vulnérabilité connue. Voir [les résultats de sécurité](./security-findings.md).

La vérification API n’a pas pu être exécutée utilement, faute de serveur local
sur `127.0.0.1:8787`. Aucun résultat de cette commande ne prouve que les routes
sont protégées ou non.

## Signalement de dépendance historique

**DK-DEP-001 :** `sprintf-js@1.1.3`, GHSA-hp3w-g68c-fv3c, reste transitive dans la chaîne Electron. Cet avis historique n’est pas retourné par `npm audit` le 7 novembre ; revalider son statut auprès du registre. Il n’est pas compté dans l’audit courant et n’est pas déclaré corrigé.

## Validations non exécutées

1. **Autorisations exhaustives :** les tests API couvrent les lectures/écritures viewer, des permissions operator/admin et des cas d’isolation multi-instance, mais pas une campagne route × rôle × instance ni des tests systématiques d’accès horizontal/vertical sur les 80 chemins.
2. **OIDC fournisseur réel :** un fournisseur HTTP local simulé vérifie maintenant state, nonce, PKCE, rôle, issuer, audience, expiration et signature invalide ; aucun fournisseur externe de test ni parcours dans l’application empaquetée n’a été utilisé.
3. **Interface :** pas de suite E2E navigateur authentifiée, de capture réseau complète, ni de contrôle clavier/focus/accessibilité par page.
4. **Dynamique et fichiers :** ZAP/DAST, fuzzing, corpus de fichiers hostiles, tests de taille/MIME/traversal et tests de charge non exécutés.
5. **Scanners :** Gitleaks, Trivy, Semgrep et OSV-Scanner indisponibles dans l’environnement. Le relevé des fichiers de secrets suivis par Git est un contrôle de surface limité, pas une détection de secrets exhaustive ; l’historique Git n’a pas été scanné.
6. **Infrastructure :** aucun scan d’image/conteneur ou d’IaC, et pas de test TLS/CSP/HSTS/cookies via un proxy de production. Les fichiers workflow ont seulement été analysés syntaxiquement.
7. **CI/CD :** aucun run GitHub Actions n’a été lancé ; la compatibilité Node 22, runners Windows/Linux et publication de release reste à confirmer. Node local est 26.6.0.
8. **Plateformes :** aucun appareil Android/iOS physique, aucun runner Windows/Linux et aucun package natif complet de ces plateformes validé pendant cette passe.
9. **Résilience des données :** backup/restore, interruption des transactions, rollback des migrations et charge de données production-sized non testés.
10. **Couverture :** aucun rapport de couverture ligne/branche ou matrice de couverture par endpoint. Le nombre de tests réussis ne signifie pas le même nombre d’exigences sécurité couvertes.
11. **Transport Flutter Manager en HTTP :** Android désactive désormais le trafic en clair et refuse les profils HTTP, même avec consentement. Sur macOS, Windows et Linux, HTTP reste limité aux hôtes locaux/privés et transmet toujours les credentials sans chiffrement. Aucun essai physique Android ni interception sur LAN n’a été réalisé.

## Avertissements non bloquants observés

- Les processus Node locaux ont émis `[DEP0205]` pour `module.register()` ; l’environnement local Node 26 diffère de la cible CI Node 22, qui n’a pas été exécutée ici.
- Vite Player a signalé que `__dirname` dans `vite.config.ts` n’est pas compatible avec le mode de chargement natif prévu pour une version majeure future. Les serveurs et builds actuels ont néanmoins démarré/réussi.
- L’invocation npm temporaire de pnpm a affiché un avertissement `allow-scripts` pour `fsevents@2.3.3`. Le workflow d’installation doit être confirmé sur le runner CI réel.

## Conditions de déploiement recommandées

- Ne déployer qu’avec `BOOTSTRAP_SECRET` fort et non journalisé, HTTPS/proxy correctement configuré et secrets de runtime provisionnés hors du dépôt.
- Confirmer que les endpoints de bootstrap et d’administration ne sont pas exposés au-delà du périmètre prévu.
- Exécuter avant release une campagne autorisée sur un environnement de test isolé couvrant les routes et rôles, et vérifier l’application empaquetée.
- Revalider le statut historique `sprintf-js` avant packaging ; confirmer la politique de seuils de CI et exécuter les workflows natifs sur les runners de release.
- Exécuter les workflows sur les runners natifs et conserver les preuves des artefacts/signatures.

## Décision de préparation

Au regard du risque de dépendance ouvert et des validations majeures non exécutées, les preuves disponibles ne satisfont pas les critères de certification de production définis dans la demande. Aucun résultat ne permet d’affirmer que l’application est invulnérable.
