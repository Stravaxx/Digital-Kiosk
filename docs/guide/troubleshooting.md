# Dépannage

Commencez par relever le statut HTTP, `error.code` et `error.requestId` de la
réponse API. Le serveur ne renvoie pas les détails des exceptions internes au
client : recherchez le `requestId` dans les logs serveur. Ne partagez pas
cookies, mot de passe, PIN, token CSRF, bearer ou token Device dans un ticket.
La [référence API](../reference/api) décrit les modes d'authentification.

## Installation et lancement

### Dépendances refusées ou erreur de syntaxe Node

La racine requiert Node.js 22+ et npm 10+. Vérifiez les versions avec
`node --version` et `npm --version`, puis `npm ci`. Pour le Player autonome,
installez aussi son lockfile : `npx pnpm@9.15.9 --dir clients/player install
--frozen-lockfile`.

### Adresse déjà utilisée

Le panneau/API utilisent `PORT` (4173 par défaut); le Player Web de
développement utilise normalement `8443` (le même `PORT` peut le remplacer).
Vérifiez aussi que le shell Electron n'a pas déjà démarré le même serveur.

### Démarrage bloqué par configuration ou base

* `DATABASE_URL est requis` : pour un backend hors SQLite, fournir `DB_DRIVER`
  (`postgres`, `mysql` ou `mariadb`) et `DATABASE_URL`.
* `SESSION_SECRET` ou une clé requise en production : configurer des secrets
  aléatoires de 32 caractères minimum; les valeurs automatiques ne sont que
  pour le développement.
* `DB_SYNCHRONIZE=true est interdit en production` : retirer ce réglage et
  utiliser les migrations explicites.
* `DB_DRIVER` invalide ou URL incorrecte : vérifier nom du driver, URL, accès
  réseau, droits DB et disponibilité du service.
* Erreur d'écriture storage : vérifier `DK_DATA_DIR`, `DK_IMPORTS_DIR`, les
  permissions et l'espace libre. Les fichiers sous `data/` sont des données
  runtime persistantes; ne les effacez pas comme solution générique.

Utilisez `npm run commands -- database status` pour examiner l'état des migrations. Avant une
restauration ou une mise à niveau, sauvegardez ensemble la base et les médias.

## Connexion et autorisations

### `401 AUTH_REQUIRED` ou retour à la page de login

Le cookie `dk_session` peut avoir expiré ou être absent. Se reconnecter, puis
conserver les cookies dans le client (`credentials: "include"` pour Fetch).
En HTTPS derrière un reverse proxy, vérifier `PUBLIC_ORIGIN`, `COOKIE_SECURE`
et une configuration de proxy conforme.

### `403 CSRF_REQUIRED`, `CSRF_INVALID` ou `ORIGIN_DENIED`

Obtenir un token à jour par `GET /api/auth/csrf` ou via la réponse login, et
envoyer `X-CSRF-Token` avec chaque mutation de session. Les appels cross-origin
doivent respecter `TRUSTED_ORIGINS` et conserver les credentials. Ne désactivez
pas le contrôle CSRF pour contourner l'erreur.

Pour le Player Capacitor, le serveur reconnaît les origines fixes de ses
WebViews : `capacitor://localhost` (iOS), `https://localhost` (Android) et
`http://localhost` (anciennes versions Android). Si une configuration native
personnalisée change ces origines, ajoutez uniquement l'origine exacte à
`TRUSTED_ORIGINS`; n'utilisez pas de joker.

### `403 FORBIDDEN`

Confirmer l'instance active, le rôle et la permission correspondant à
l'opération (`screens:write`, `assets:read`, etc.). Un credential mobile est limité
aux scopes accordés lors de l’approbation; une session d’une autre instance
n'accorde pas les mêmes accès.

### Bootstrap répond 409

Le premier compte existe déjà. Utiliser la page login; ne pas relancer le
bootstrap ni réinitialiser la base pour contourner la protection. En cas de
perte d'accès, suivre la procédure contrôlée de réinitialisation d'identité
de l'installation.

### OIDC redirige vers une erreur

Vérifier que la configuration est complète : issuer, client ID/secret, URI de
retour, claim de rôle et mapping. L'URL de callback doit correspondre
exactement à celle déclarée côté fournisseur. Les erreurs `OIDC_DISABLED`,
`OIDC_ROLE_UNMAPPED`, `OIDC_GROUPS_MISSING` et `OIDC_GROUP_MAPPING_INVALID`
indiquent respectivement un fournisseur absent, un mapping de rôle ou de
groupe à corriger. Voir le [guide OIDC](oidc-configuration).

## Médias, contenu et stockage

### Upload en erreur

`FILES_REQUIRED` signifie que le multipart ne contenait pas de fichier dans
le champ `files`; `FILE_TYPE_REJECTED` signifie que le type détecté n'est pas
autorisé; `FILE_TOO_LARGE` dépasse la limite configurée; `STORAGE_QUOTA`
indique un quota atteint. Vérifier également l'écriture du répertoire imports.
`POST /api/assets/import` répond intentionnellement `410
IMPORT_TRANSFORM_UNAVAILABLE`; utiliser `POST /api/assets` pour un upload
standard.

### `409 RESOURCE_VERSION_CONFLICT`

Un autre utilisateur a modifié la ressource. Recharger la ressource et
réappliquer les changements sur la version courante au lieu de renvoyer une
ancienne version.

### Média ou annonce introuvable / refusé

Vérifier que le média, l'écran cible et le contenu appartiennent à l'instance
active. Un Player ne peut lire un média que si celui-ci est référencé par son
contenu autorisé. Un média utilisé ne peut pas être supprimé (`ASSET_IN_USE`).

## Pairing et Player

### Player reste sur l'écran d'enrôlement

1. Vérifier `GET /api/health` puis `GET /api/readiness`.
2. Contrôler que le serveur Player joint le bon host/port; depuis un appareil,
   `localhost` renvoie à l'appareil lui-même.
3. Créer un nouveau ticket, utiliser son PIN avant échéance, puis approuver la
   demande dans la gestion des écrans.
4. Si le ticket est expiré, consommé ou révoqué, recommencer le pairing; ne
   pas réutiliser ses secrets.

`DEVICE_AUTH_REQUIRED` indique un token absent/invalide/révoqué.
`PAIR_NOT_FOUND` indique ticket, nonce ou PIN inconnu/expiré. Les anciennes
routes de pairing répondent `410 LEGACY_ROUTE_RETIRED`; le protocole actuel est
`/api/player/pair/*`.

### Le Player ne reçoit pas le contenu attendu

Vérifier l'écran et l'instance, l'assignation du layout, sa publication et la
présence de médias référencés. Vérifier l'heure système pour les fenêtres de
programmation et le heartbeat/diagnostics du Player.

## Documentation et tests

* Documentation locale : `npm run docs:dev`.
* Vérification de build VitePress/TypeDoc : `npm run docs:build`.
* Vérification des contrats API : `npm run api:verify`.
* Tests projet : `npm test`.

Si un build docs échoue, noter le premier lien invalide ou fichier source
indiqué; ne supprimer pas les répertoires de données ou les modifications
locales pour tenter de réparer le build.
