# Modèle de menaces

## Actifs à protéger

- Identifiants, sessions, secrets de bootstrap et credentials API.
- Autorisations, rôles, groupes et isolation entre instances.
- Pairing, jetons et commandes des écrans/Players.
- Médias, layouts, playlists, assets et fichiers persistants.
- Journaux d’audit et configuration opérationnelle.
- Disponibilité du serveur, des Players et des processus de mise à jour.
- Intégrité des builds, dépendances, packages et workflows de release.

## Acteurs considérés

- Visiteur anonyme sur une interface/API exposée.
- Utilisateur authentifié sans permission adéquate.
- Utilisateur autorisé tentant un accès horizontal ou inter-instance.
- Contenu ou fichier fourni par un utilisateur ou un Player.
- Contenu Web hostile ouvert dans une fenêtre Electron.
- Processus local ou service tiers configuré (OIDC, SMTP, distribution).
- Dépendance ou artefact de build compromis.

## Frontières

Navigateur/API, renderer/processus principal Electron, processus local/API, Player/API, Manager/API, API/base de données, API/système de fichiers et environnement de build/service externe.

## Matrice risques–contrôles–tests

| ID | Scénario réaliste | Actif / impact | Contrôle observé | Test / état |
|---|---|---|---|---|
| TM-01 | Un client distant atteint le bootstrap derrière un proxy qui fait apparaître le pair comme loopback | Création d’un administrateur, intégrité et confidentialité | En production, le loopback ne suffit plus ; secret bootstrap requis et comparé en temps constant | Tests unitaires et API de non-régression réussis ; HIGH corrigé |
| TM-02 | Une page ou navigation externe compromet le renderer privilégié ou tente d’obtenir un secret | Secrets et contrôle local Electron | Politique d’origine, refus des popups, transfert HTTP(S) externe au navigateur, IPC restreint | Tests Electron de navigation, IPC et échappement réussis ; HIGH corrigé |
| TM-03 | Un utilisateur modifie un identifiant pour lire ou modifier l’objet d’une autre instance | Confidentialité/intégrité multi-instance | Permissions serveur et filtrage d’instance présents dans les modules | Des tests API ciblés existent ; couverture complète de chaque endpoint non réalisée pendant cette passe |
| TM-04 | Un utilisateur abuse d’un rôle, d’une session expirée ou d’un endpoint direct | Privilèges et données administratives | Auth, CSRF et permissions côté serveur | Quelques scénarios couverts par les tests existants ; matrice exhaustive anonymous/authenticated/role non exécutée |
| TM-05 | Un fichier, une archive, un nom de fichier ou un média malveillant exploite l’import ou le service d’assets | Exécution, traversal, disponibilité, confidentialité | Validation/stockage existent dans les routes assets ; portée complète non attestée ici | Pas de corpus hostile, fuzzing, scan DAST ni test de limites durant cette passe |
| TM-06 | Un attaquant falsifie ou rejoue un flux OIDC/mobile/Player, ou intercepte un flux Manager configuré en HTTP | Identité, session ou appairage | Flux OIDC avec contrôle de signature JWS via JWKS, state/nonce/PKCE ; pairing et rotation présents ; Android bloque HTTP au niveau natif et refuse les profils HTTP; HTTP desktop reste limité aux hôtes locaux/privés | Tests OIDC avec issuer local simulé, jeton signé par clé inconnue et claims invalides ; tests Manager couvrent consentement et refus Android sans requête réseau. L’interception LAN, le fournisseur OIDC externe et les appareils physiques ne sont pas testés |
| TM-07 | Une origine Web tierce appelle le backend local Player | Accès aux données/opérations locales | CORS exact et refus des origines non approuvées pour l’API locale | Test backend Player réussi ; le CORS ne remplace pas l’authentification |
| TM-08 | Un appelant tente de réutiliser le jeton Electron de supervision pour écrire ou changer d’instance | Données de supervision et opérations | Jeton gardé dans le main process, URL loopback, chemins fixes en lecture et scope d’instance par défaut | Tests Electron/API de portée réussis selon la suite enregistrée dans le dépôt |
| TM-09 | Une dépendance vulnérable est exploitée dans la chaîne de build/package | Intégrité du package et disponibilité du build | Lockfiles et audits automatisés au seuil HIGH | Avis modéré `sprintf-js` toujours présent dans la chaîne `electron-builder` ; risque non résolu |
| TM-10 | Une erreur de release, migration ou interruption corrompt les données | Disponibilité et intégrité | Migrations, backup/restore et readiness existent | Builds et readiness locale vérifiés ; restauration, rollback et déploiement réel non testés |
| TM-11 | Un appareil mobile distant devient compromis ou tente d’utiliser une session navigateur | Contrôle administratif hors réseau | Enrôlement approuvé, preuve Ed25519, scopes limités, révocation, expiration courte et interdiction des sessions cookies | Endpoint `/api/mobile/connect/remote/status`, test de refus Bearer et revue du modèle de menaces ajoutés |

## Référentiels et portée

Les scénarios reprennent des catégories pertinentes d’OWASP ASVS, OWASP WSTG, OWASP API Security Top 10 et NIST SSDF : authentification, contrôle d’accès, validation des entrées, gestion des sessions, sécurité des API, intégrité des dépendances et pipeline de livraison.

Cette matrice est un modèle de travail orienté vers les composants observés. Elle n’est pas une attestation ASVS/WSTG/NIST complète : plusieurs scénarios restent sans test dynamique ou de bout en bout.
