# Référence API Digital Kiosk V2

Cette page décrit les routes enregistrées par le backend courant (`server/app.ts`,
`server/modules/**/routes.ts`, `server/modules/operations/reports.ts` et
`server/modules/shared.ts`). Les anciennes routes V1 ne sont pas un contrat
actif. Les schémas de validation faisant autorité sont dans
`packages/contracts/src/index.ts` et dans les schémas Zod des modules.

## Conventions, authentification et erreurs

L'API partage l'origine du panneau en développement (`http://127.0.0.1:4173`).
Le port est configurable avec `PORT`; en mode indépendant, utilisez l'origine
du serveur configuré. Les réponses JSON ne sont **pas** enveloppées
systématiquement dans `{ "ok": true }` : chaque route retourne sa propre forme.
Les erreurs ont le format uniforme suivant :

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Les données envoyées sont invalides.",
    "requestId": "ID_DE_REQUETE",
    "fieldErrors": { "name": "Required" }
  }
}
```

`fieldErrors` n'est présent que pour les erreurs de validation. Les erreurs
`AppError` utilisent le même objet sans `fieldErrors`; les erreurs imprévues
renvoient `500 INTERNAL_ERROR`. Les codes fréquemment rencontrés sont
`400 VALIDATION_ERROR`, `401 AUTH_REQUIRED` ou `DEVICE_AUTH_REQUIRED`,
`403 FORBIDDEN`, `403 CSRF_REQUIRED`/`CSRF_INVALID`, `404 ROUTE_NOT_FOUND`,
`409` (conflit de version, état ou quota), `410 LEGACY_ROUTE_RETIRED`,
`413 FILE_TOO_LARGE`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR` et `503`
pour l'indisponibilité de readiness. Les erreurs précises des opérations sont
indiquées dans les sections concernées et dans le message renvoyé.
Sauf réponse binaire, HTML ou redirection précisée dans une ligne, chaque
route documentée utilise ce même format d'erreur; les exemples de chaque
section montrent les erreurs métier spécifiques vérifiées dans son handler.

### Modes d'identification

* **Session panneau** : cookie HttpOnly `dk_session`, établi par login ou
  callback OIDC. Une mutation provenant
  d'une session doit aussi envoyer `X-CSRF-Token` reçu de `/api/auth/login`,
  `/api/auth/csrf` ou l'activation d'instance. Les appels navigateur doivent
  conserver les cookies (`credentials: "include"`).
* **Credential mobile** : token d’accès dans l’en-tête HTTP `Authorization`; le type de schéma est `B&#101;arer`. Les permissions sont limitées aux scopes du credential. Le token complet
  n’est remis qu’une fois par `/api/mobile/connect/exchange`.
* **Player** : `Authorization: Device <deviceToken>`. Cette identité n'autorise
  que les routes Player et les médias nécessaires à son écran.
* **Supervision Electron** : `Authorization: DesktopMonitor <token>` sur les
  routes de monitoring compatibles, si `DESKTOP_MONITOR_TOKEN` est configuré.
* Les noms entre chevrons (`<...>`) sont des **placeholders à remplacer** et
  rendent les commandes non exécutables telles quelles. Ils ne représentent
  pas des identifiants réellement publiés. Les exemples JSON avec
  `"<UUID>"`, `"<token>"` ou `"<valeur>"` sont illustratifs; obtenez ces
  valeurs par le flux indiqué. N'envoyez pas `X-API-Key` : ce n'est pas le
  mécanisme d'authentification de l'API V2.

Les mutations de session nécessitent CSRF, sauf endpoints explicitement
exemptés (bootstrap, login, reset de mot de passe, pairing Player et endpoints
de protocole Player). Les credentials mobiles et Device ne sont pas soumis au
contrôle CSRF de session. Les routes mutantes appliquent en plus la validation
d'Origin configurée par le serveur.

### Exemple exécutable sans secret

Avec le serveur local démarré, cette commande est directement exécutable :

```bash
curl -i http://127.0.0.1:4173/api/health
```

Exemple de réponse réelle (valeurs temporelles/version variables) :

```json
{
  "ok": true,
  "service": "digital-kiosk-api",
  "version": "2.0.0",
  "time": "2026-11-07T16:30:00.000Z"
}
```

## Santé et description runtime

| Méthode et route | Accès | Requête | Succès |
| --- | --- | --- | --- |
| `GET /api/health` | Public | Aucune | `{"ok":true,"service":"digital-kiosk-api","version":"…","time":"…"}` |
| `GET /api/readiness` | Public | Aucune | `{"ready":true,"database":true,"storage":true}`; HTTP 503 si la base ou le dossier imports n'est pas prêt. |
| `GET /api/openapi.json` | Public | Aucune | Document minimal `openapi: "3.1.0"`, `info`, `servers` et `paths`. Les objets de routes sont vides; ce n'est pas un schéma OpenAPI détaillé. |
| `GET /ws/system-sync` (WebSocket) | Session panneau valide | Upgrade WebSocket; aucune charge utile de requête | Message initial `{"type":"connected","version":1,"serverTime":"…","requestId":"…"}`; ping périodique, fermeture si pong absent. |

## Authentification, instances, utilisateurs et rôles

Permissions dans la colonne accès : `security:read` et `security:write` sont
requises pour les opérations d'administration correspondantes. Quand la route
requiert seulement une session, le contrôle d'instance et de rôle indiqué
ci-dessous est effectué dans le handler. Les handlers d'administration
utilisateurs/instances requièrent aussi une session panneau; ne pas en déduire
qu'un credential à scope `security:*` suffit lorsqu'une session est indiquée.

| Méthode et route | Accès | Requête | Succès |
| --- | --- | --- | --- |
| `GET /api/auth/status` | Public | Aucune | `{"initialized":true,"instanceName":"…"}` |
| `GET /api/auth/oidc` | Public, OIDC activé | Aucune; redirige vers le fournisseur | Réponse HTTP de redirection; OIDC désactivé : 404 `OIDC_DISABLED`; indisponibilité fournisseur : redirection vers `/login?federated=unavailable`. |
| `GET /api/auth/oidc/callback` | Public, cookie signé du flux OIDC | Paramètres OAuth du fournisseur | Redirection après login; les erreurs redirigent vers `/login?federated=failed`. |
| `POST /api/auth/bootstrap` | Boucle locale en développement; en production fournir `X-DK-Bootstrap-Secret`; seulement avant le premier compte | `{"username":"admin","password":"<12 caractères ou plus>","displayName":"Administrateur","instanceName":"Kiosque","locale":"fr","timeZone":"Europe/Paris"}` | HTTP 201 `{"user":{…}}`. La route amorce le compte mais n'ouvre pas de session; appeler ensuite login. |
| `POST /api/auth/login` | Public, limitation de débit | `{"username":"admin","password":"<mot-de-passe>"}` | `{"user":{…},"csrfToken":"<jeton>","expiresAt":"…"}` et cookie `dk_session`. |
| `GET /api/auth/session` | Session panneau ou credential mobile | Aucune | `{"user":{…},"federated":false}`. |
| `GET /api/auth/instances` | Session panneau | Aucune | `{"records":[{"id":"<UUID>","name":"Kiosque","role":"admin","active":true}]}`. |
| `POST /api/auth/instances/:instanceId/activate` | Membre de l'instance; session + CSRF | Paramètre `instanceId`; body vide | `{"activeInstanceId":"<UUID>","csrfToken":"<nouveau-token>"}`. Remplace le token CSRF courant. |
| `POST /api/auth/instances` | Session panneau `security:write` et rôle admin | `{"name":"Kiosque secondaire"}` | HTTP 201 `{"instance":{…},"membership":{"username":"admin","role":"admin"}}`. |
| `POST /api/auth/instances/:instanceId/members` | Session; rôle admin dans l'instance cible | `{"username":"operateur","role":"operator","permissions":[],"groupIds":[]}` | HTTP 201 `{"user":{…}}`. |
| `DELETE /api/auth/instances/:instanceId/members/:username` | Session; rôle admin dans l'instance | Paramètres; aucune charge utile | `{"removed":true}`. Le dernier admin et l'auto-suppression sont refusés (409). |
| `PUT /api/auth/profile` | Session + CSRF | `{"displayName":"Nom affiché","locale":"fr"}`; changement mot de passe : ajouter `currentPassword` et `password` (12 caractères min.) | `{"user":{…,"federated":false},"sessionInvalidated":false}`; après changement du mot de passe, `sessionInvalidated:true`. |
| `POST /api/auth/users/:username/password-reset` | Session panneau `security:write` | Aucune charge utile | `{"resetUrl":"…","expiresAt":"…"}`. Traiter le lien comme un secret. |
| `POST /api/auth/password-reset/complete` | Public, jeton à usage unique | `{"token":"<jeton de reset>","password":"<nouveau mot de passe 12+ caractères>"}` | `{"reset":true}`. |
| `GET /api/auth/csrf` | Public sans session; session si authentifié | Aucune | `{"csrfToken":"<token>"}`; chaîne vide sans session valide. |
| `POST /api/auth/logout` | Session facultative + CSRF si session présente | Aucune | `{"ok":true}` et cookies de session supprimés; une URL de logout OIDC peut être incluse. |
| `GET /api/auth/permissions` | `security:read` | Aucune | `{"roles":[{"role":"admin","name":"admin","permissions":[…],"custom":false}]}`. |
| `POST /api/auth/roles` | Session panneau `security:write` + CSRF | `{"id":"operator-plus","name":"Opérateur+","permissions":["screens:read"]}` | HTTP 201 `{"role":{…}}`. |
| `PUT /api/auth/roles/:id` | Session panneau `security:write` + CSRF | Même objet sans `id` (identifiant pris dans le chemin) | `{"role":{…}}`. |
| `DELETE /api/auth/roles/:id` | Session panneau `security:write` + CSRF | Paramètre; aucune charge utile | `{"removed":true}`; rôle affecté à un membre refusé avec 409. |
| `GET /api/auth/users` | Session panneau `security:read` | Aucune | `{"records":[{"username":"operateur",…}]}`. |
| `POST /api/auth/users` | Session panneau `security:write` + CSRF | `{"username":"operateur","password":"<12 caractères ou plus>","displayName":"Opérateur","role":"operator","permissions":[],"groupIds":[]}` | HTTP 201 `{"user":{…}}`. |
| `PUT /api/auth/users/:username` | Session panneau `security:write` + CSRF | Au moins un champ parmi `displayName`, `password`, `role`, `permissions`, `groupIds`, `disabled`; mot de passe 12+ caractères | `{"user":{…}}`. |
| `DELETE /api/auth/users/:username` | Session panneau `security:write` + CSRF | Paramètre; aucune charge utile | `{"removed":true}`; les protections de dernier administrateur s'appliquent. |
| `GET /api/auth/api-keys` | Session panneau `security:read` | Aucune | `{"records":[…]}`; les valeurs secrètes ne sont pas réémises. |
| `POST /api/auth/api-keys` | Session panneau `security:write` + CSRF | `{"ownerId":"integration","scopes":["screens:read"],"expiresAt":"2026-12-01T00:00:00.000Z"}` (`expiresAt` facultatif) | HTTP 201 `{"credential":{"id":"…","ownerId":"integration","scopes":["screens:read"],"expiresAt":"…"},"token":"<secret à conserver>"}`. |
| `DELETE /api/auth/api-keys/:id` | Session panneau `security:write` + CSRF | Paramètre; aucune charge utile | `{"revoked":true}`. |

`<mot-de-passe>`, UUID et tokens ci-dessus sont des placeholders, pas des
identifiants prêts à l'emploi. Les commandes de login/bootstrap doivent être
construites avec les valeurs choisies localement. Un mot de passe ne doit
jamais être placé dans un dépôt ou un historique shell partagé.

Les groupes sont des ressources sécurisées. Routes exactes :

| Méthode et route | Accès | Exemple de requête et réponse |
| --- | --- | --- |
| `GET /api/auth/groups` | `security:read` | Query pagination/recherche; `{"records":[…],"meta":{…}}`. |
| `GET /api/auth/groups/:id` | `security:read` | Retourne `{"record":{…}}`. |
| `POST /api/auth/groups` | `security:write` + CSRF | `{"name":"Opérations","data":{"description":"Équipe ops","permissions":["screens:read"]}}`; retourne 201/200 `{"record":{…}}`. |
| `DELETE /api/auth/groups/:id` | `security:write` + CSRF | Retourne `{"removed":true}`. |

## Ressources : layouts, playlists et templates

Les trois collections sont enregistrées par le même handler générique. Les
routes concrètes et droits sont :

| Méthode et route | Accès | Requête et succès |
| --- | --- | --- |
| `GET /api/layouts` | `layouts:read` | Query optionnelle `limit` (1–200, défaut 50), `offset` (0) et `search`; retourne `{"records":[…],"meta":{"limit":50,"offset":0,"total":0}}`. |
| `GET /api/layouts/:id` | `layouts:read` | `id` de ressource; retourne `{"record":{…}}`. |
| `POST /api/layouts` | `layouts:write` + CSRF | `{"id":"<UUID facultatif>","name":"Accueil","data":{…},"version":1}`; retourne HTTP 201 (nouveau) ou 200 (mise à jour), `{"record":{…}}`. Un layout envoyé avec `version` doit correspondre à la version existante. |
| `DELETE /api/layouts/:id` | `layouts:write` + CSRF | Aucune charge utile; retourne `{"removed":true}`. |
| `POST /api/layouts/:id/publish` | `layouts:write` + CSRF | Aucune charge utile; publie le snapshot validé et retourne `{"record":{…}}`. |
| `GET /api/playlists` | `playlists:read` | Même query de pagination; retourne `records` et `meta`. |
| `GET /api/playlists/:id` | `playlists:read` | Retourne `{"record":{…}}`. |
| `POST /api/playlists` | `playlists:write` + CSRF | `{"name":"Accueil","data":{"items":[…],"screenIds":["<UUID>"],"groupIds":["<UUID>"],"state":"draft"}}`; les items sont validés par `playlistItemSchema`; les cibles doivent appartenir à l’instance active. Les listes de cibles sont facultatives et vides par défaut. Retourne `{"record":{…}}` (201/200). |
| `POST /api/playlists/:id/publish` | `playlists:write` + CSRF | Aucune charge utile; publie un snapshot de la playlist et retourne `{"record":{…,"publishedData":{…},"publishedAt":"…"}}`. |
| `POST /api/playlists/:id/unpublish` | `playlists:write` + CSRF | Aucune charge utile; retire le snapshot et rend la playlist indisponible au Player. |
| `DELETE /api/playlists/:id` | `playlists:write` + CSRF | Retourne `{"removed":true}`. |
| `GET /api/templates` | `layouts:read` | Query de pagination/recherche; retourne `records` et `meta`. |
| `GET /api/templates/:id` | `layouts:read` | Retourne `{"record":{…}}`. |
| `POST /api/templates` | `layouts:write` + CSRF | `{"name":"Modèle","data":{…}}`; retourne `{"record":{…}}` (201/200). |
| `DELETE /api/templates/:id` | `layouts:write` + CSRF | Retourne `{"removed":true}`. |

Les exemples `…` dans les données métiers ne sont pas des layouts complets
exécutables; consultez les types `layoutDataSchema`, `playlistItemSchema` et
`ResourceRecordInput` dans `packages/contracts/src/index.ts`.

## Annonces et contenu de remplacement

Toutes les routes d'annonce utilisent l'instance active; lecture `assets:read`,
écriture `assets:write` avec CSRF. Body de création/mise à jour :

```json
{
  "name": "Maintenance",
  "data": {
    "title": "Maintenance",
    "message": "Interruption prévue.",
    "priority": "normal",
    "startsAt": "2026-11-08T09:00:00+01:00",
    "endsAt": "2026-11-08T10:00:00+01:00",
    "screenIds": ["<UUID-écran>"],
    "groupIds": ["<UUID-groupe>"],
    "enabled": true
  }
}
```

Les dates doivent être ISO avec décalage, la fin après le début, et les
écrans et groupes ciblés doivent appartenir à l'instance. Chaque liste est
facultative individuellement, mais au moins une des deux doit contenir une
cible. Le Player reçoit l'annonce si son écran est ciblé ou si le groupe ciblé
est associé à la salle de cet écran.

| Méthode et route | Succès / erreur notable |
| --- | --- |
| `GET /api/announcements` | Query pagination/recherche; `{"records":[…],"meta":{…}}`. |
| `POST /api/announcements` | Crée ou met à jour; HTTP 201/200 `{"record":{…}}`. |
| `POST /api/announcements/:id` | Remplace les données du brouillon identifié; même body; `{"record":{…}}`. `version` optimiste facultative, conflit 409 si périmée. |
| `DELETE /api/announcements/:id` | `{"removed":true}`. |
| `POST /api/announcements/:id/publish` | Aucune charge utile; retourne `{"record":{…}}` avec snapshot publié. |
| `POST /api/announcements/:id/unpublish` | Aucune charge utile; retourne `{"record":{…}}` sans snapshot publié. |
| `GET /api/content/replacement` | `assets:read`; retourne `{"record":{"message":"","sourceType":"media","sourceId":"","publishedAt":null}}`. |
| `POST /api/content/replacement/publish` | `assets:write` + CSRF; body `{"message":"…","sourceType":"media","sourceId":"<UUID-média>"}` (ou `playlist`); retourne `{"record":{"message":"…","sourceType":"media","sourceId":"…","publishedAt":"…"}}`. Média/playlist absent : 404. |

## Salles, calendrier et métriques

Ces routes requièrent les permissions `rooms:read`/`rooms:write` ou
`meetings:read`/`meetings:write`, avec CSRF pour les mutations.

| Méthode et route | Requête | Succès |
| --- | --- | --- |
| `GET /api/rooms` | Pagination/recherche | `{"records":[…],"meta":{…}}`. |
| `POST /api/rooms` | Body complet `RoomInput` (`roomSchema`) | HTTP 201/200 `{"record":{…}}`; le même endpoint crée ou met à jour par `id`. |
| `PUT /api/rooms/:id` | Body complet `RoomInput`; `id` vient du chemin | `{"record":{…}}`. |
| `DELETE /api/rooms/:id` | Paramètre; aucune charge utile | `{"removed":true}`; 409 `ROOM_IN_USE` tant qu'un événement référence la salle. |
| `GET /api/meetings` | Query optionnelle `from` et `to` (ISO datetime, à fournir ensemble), `roomId`, `status`, `search`, `limit`, `offset` | `{"records":[…],"meta":{…}}`. |
| `POST /api/meetings` | Body `MeetingInput` (`meetingSchema`); updates require `expectedVersion` from the last read | HTTP 201/200 `{"record":{…}}`; 409 `MEETING_VERSION_REQUIRED` or `MEETING_VERSION_CONFLICT` includes `error.details.current` and `error.details.submitted` for explicit conflict resolution. |
| `DELETE /api/meetings/:id` | Paramètre; aucune charge utile | `{"removed":true}`. |

Une mise à jour concurrente conserve la version déjà enregistrée et retourne par
exemple `{"error":{"code":"MEETING_VERSION_CONFLICT","message":"Cet événement a été modifié depuis son chargement.","details":{"current":{"id":"…","title":"Version serveur","version":4},"submitted":{"title":"Version locale"}}}}`.
Le client doit demander à l’utilisateur de choisir une version, puis réessayer
avec `expectedVersion` égal à la version serveur actuelle ; un nouvel échec de
version reste un conflit et ne doit pas être écrasé automatiquement.
| `GET /api/metrics/rooms/usage` | `from` et `to` optionnels mais à fournir ensemble, dates ISO datetime; optionnels `roomId`, `limit`, `offset`, `search` | `{"records":[{"roomId":"…","roomName":"Salle 1","eventCount":1,"durationMinutes":60}],"meta":{"limit":50,"offset":0,"total":1}}`. |

## Médias et stockage

| Méthode et route | Accès | Requête / succès / erreurs |
| --- | --- | --- |
| `GET /api/assets` | `assets:read` | Query `limit`, `offset`, `search`; `{"records":[…],"meta":{"limit":50,"offset":0,"total":…}}`. |
| `POST /api/assets` | `assets:write` + CSRF | `multipart/form-data`, un ou plusieurs champs fichier nommés `files`; HTTP 201 `{"records":[…]}`. Types non autorisés : 400 `FILE_TYPE_REJECTED`; quota : 409 `STORAGE_QUOTA`; taille : 413 `FILE_TOO_LARGE`. |
| `POST /api/assets/import` | `assets:write` + CSRF | Route actuellement désactivée; répond 410 `IMPORT_TRANSFORM_UNAVAILABLE`. Utiliser l'upload standard. |
| `GET /api/assets/:id/blob` | Session `assets:read`, ou Device token si le média est référencé par le contenu de l'écran | Réponse binaire avec `Content-Type`, `Content-Length` et disposition inline; pas JSON. 404 si média/fichier absent, 403 si accès refusé. |
| `DELETE /api/assets/:id` | `assets:write` + CSRF | `{"removed":true}`; 409 `ASSET_IN_USE` si le média est référencé. |
| `GET /api/storage/stats` | `operations:read` ou `assets:write` | `{"usedBytes":…,"quotaBytes":…,"maxUploadBytes":…,"…":…,"categories":[…]}`. Les capacités disque sont incluses quand disponibles. |
| `GET /api/storage/policy` | `operations:read` | Paramètres de politique effectifs, avec `"storage":"local"`. |

Exemple d'upload (template non exécutable tant que les deux placeholders ne
sont pas remplacés par un token réel et un fichier existant) :

```bash
curl -X POST 'http://127.0.0.1:4173/api/assets' \
  -H 'Authorization: <valeur-du-header-de-credential>' \
  -H 'X-CSRF-Token: <csrf-token>' \
  -F 'files=@<chemin-vers-image.jpg>'
```

Un navigateur avec session enverra plutôt le cookie de session, avec
`credentials: "include"` et `X-CSRF-Token`.

## Écrans, pairing et protocole Player

Les routes d'administration d'écran nécessitent `screens:read` ou
`screens:write` (session ou credential mobile possédant le scope). Les mutations
par session nécessitent CSRF. Les routes de pairing ouvertes ont des limites
de débit. Le protocole est basé sur des tickets et preuves cryptographiques;
ne réutilisez pas un ancien PIN/ticket dans vos scripts.

| Méthode et route | Accès et exemple de requête | Succès |
| --- | --- | --- |
| `GET /api/screens` | `screens:read`; query `limit`, `offset`, `search`, `status`, `roomId` | `{"records":[…],"meta":{"limit":50,"offset":0,"total":…}}`. |
| `GET /api/screens/:id` | `screens:read` | `{"record":{…},"pendingCommands":0}`. |
| `POST /api/screens` | `screens:write`; body conforme à `screenSchema` | 201 nouveau / 200 remplacement, `{"record":{…}}`. |
| `PUT /api/screens/:id` | `screens:write`; body conforme à `screenUpdateSchema` | `{"record":{…}}`. |
| `POST /api/screens/:id/transfer` | Session panneau `screens:write`; `{"targetInstanceId":"<UUID>"}`; l'acteur doit être admin des deux instances | `{"record":{…}}`; identité/token et commandes pendantes invalidés. |
| `DELETE /api/screens/:id` | `screens:write` | `{"removed":true}`; supprime/révoque les associations liées selon le handler. |
| `POST /api/screens/:screenId/command` | Session panneau `screens:write`; `{"command":"reload","payload":{},"idempotencyKey":"<16+ caractères>"}` | HTTP 202 `{"command":{…},"replayed":false}`; clé répétée peut renvoyer `replayed:true`. |
| `POST /api/screens/commands/bulk` | Session panneau `screens:write`; `{"screenIds":["<UUID>"],"command":"reload","payload":{},"idempotencyKey":"<16+ caractères>"}` | HTTP 202 `{"records":[…]}`; 1–200 cibles requises. |
| `POST /api/screens/rotate-token/bulk` | Session panneau `screens:write`; `{"screenIds":["<UUID>"],"idempotencyKey":"<clé>"}` | HTTP 202 `{"records":[…]}`. |
| `POST /api/player/pair/init` | Public; `{"deviceId":"<16+ caractères>","deviceName":"Écran accueil","platform":"linux","publicKey":"<clé publique>"}` | HTTP 201 `{"ticketId":"<UUID>","pin":"<8 chiffres>","nonce":"<secret>","expiresAt":"…"}`. |
| `GET /api/player/pair/status` | Public, mais query `ticketId` et `nonce` requis | `{"ticket":{…}}`; nonce incorrect/inconnu : 404. |
| `GET /api/player/pair/requests` | `screens:write` | `{"records":[…]}` demandes en attente. |
| `POST /api/player/pair/lookup` | `screens:write`; `{"pin":"<8 chiffres>"}` | `{"ticket":{…}}`; PIN erroné/expiré : 404 `PAIR_NOT_FOUND`. |
| `POST /api/player/pair/approve` | `screens:write`; `{"ticketId":"<UUID>","screenName":"Écran accueil","roomId":"<UUID-facultatif>","layoutId":"<UUID-facultatif>"}` | `{"ticket":{…},"screen":{…}}`. |
| `POST /api/player/pair/claim` | Public; `{"ticketId":"<UUID>","pin":"<8 chiffres>","nonce":"<nonce>","deviceId":"<16+ caractères>","proof":"<signature de clé privée>"}` conforme à `pairingClaimSchema` | HTTP 201 `{"deviceToken":"<secret>","screenId":"<UUID>"}`; preuve invalide : 401, expiré/non approuvé : 409. |
| `POST /api/player/pair/revoke` | `screens:write` | Body `{"ticketId":"<UUID>"}`; `{"revoked":true}`. |
| `GET /api/player/authorize` | `Authorization: Device <deviceToken>` | Statut d'autorisation et écran; credential absent/révoqué : 401. |
| `GET /api/player/bootstrap` | Device token | Snapshot `{"screen":{…},"layout":{…},"contentReplacement":{…},"announcements":[…],"broadcast":{…},"offlineRetentionDays":30,"serverTime":"…","contract":{"protocolVersion":…,"minimumPlayerVersion":"…","supportedLayoutSchemaVersions":[…]}}`. |
| `GET /api/player/context` | Device token | `{"rooms":[…],"meetings":[…],"groups":[…],"playlists":[…],"logoBanner":{"enabled":false,"logos":[]},"serverTime":"…"}`; visibilité filtrée selon le layout assigné. Les logos sont limités aux images prêtes de la même instance. |
| `POST /api/player/diagnostics` | Device token; `{"entries":[{"source":"media","code":"MEDIA_UNAVAILABLE","severity":"warn"}]}` | HTTP 202 `{"accepted":1}`; 1–20 entrées. |
| `POST /api/player/renew-challenge` | Device token | HTTP 201 `{"challengeId":"<UUID>","nonce":"<secret>","deviceId":"…","screenId":"…","expiresAt":"…"}`. |
| `POST /api/player/rotate-token` | Device token courant; `{"challengeId":"<UUID>","nonce":"<nonce>","proof":"<signature Base64>"}` | HTTP 201 `{"deviceToken":"<nouveau-secret>","screenId":"<UUID>","previousTokenRevoked":true}`. |
| `POST /api/player/heartbeat` | Device token; body selon `heartbeatSchema`, par ex. `{"deviceId":"<16+ caractères>","status":"online","playerVersion":"2.0.0","metrics":{},"currentLayoutId":"<UUID>"}` | `{"accepted":true,"commands":[…],"contentReplacement":{…},"announcements":[…],"broadcast":{…},"logoBanner":{"enabled":false,"logos":[]}}`; le Player reçoit la configuration actualisée à chaque heartbeat. |
| `POST /api/player/command-ack` | Device token; `{"commandId":"<UUID>","success":true,"result":{}}` | `{"accepted":true}`. |

Les réponses contenant tokens/PIN/challenges sont des secrets à durée limitée :
ne les journalisez pas et ne les recopiez pas dans une documentation partagée.
Les exemples de protocole avec chevrons ne sont pas des commandes exécutables.

## Application mobile : autorisation et sessions

Le parcours mobile est un flux de demande, approbation par admin, puis échange
à usage unique. Les endpoints de statut exigent le poll-token dans le header
`X-Mobile-Poll-Token`; ils ne nécessitent pas la session de l'admin.

| Méthode et route | Requête / accès | Succès |
| --- | --- | --- |
| `GET /api/mobile/connect/auth` | Public, aucune | `{"version":2,"authorization":"Bearer","flow":"poll-and-exchange","tokenReturnedOnce":true}`. |
| `POST /api/mobile/connect/init` | Public; `{"deviceId":"<16+ caractères>","deviceName":"Gestionnaire mobile","platform":"ios","clientVersion":"2.0.0"}` | HTTP 201 `{"requestId":"<UUID>","pollToken":"<secret>","expiresAt":"…"}`. |
| `GET /api/mobile/connect/status?requestId=<UUID>` | Public + `X-Mobile-Poll-Token: <pollToken>` | `{"requestId":"…","state":"pending"}`; quand approuvé `state:"approved"` et `exchangeToken`. |
| `GET /api/mobile/connect/requests` | `security:write` | `{"records":[…]}` demandes à traiter. |
| `POST /api/mobile/connect/approve` | `security:write` + CSRF; `{"requestId":"<UUID>","approved":true}` | `{"requestId":"…","state":"approved"}`; refus donne `state:"refused"`. |
| `POST /api/mobile/connect/exchange` | Public; `{"requestId":"<UUID>","pollToken":"<poll-token>","exchangeToken":"<exchange-token>"}` | HTTP 201 `{"accessToken":"<secret>","tokenType":"Bearer","scopes":[…],"expiresAt":"…","accountName":"…","instanceId":"…","instanceName":"…"}`. Le secret n'est remis qu'une fois. |
| `POST /api/mobile/connect/rotate` | Bearer mobile courant | Aucune charge utile; renvoie `{"accessToken":"<nouveau-secret>","expiresAt":"…","tokenType":"Bearer"}` et invalide l'ancien. |
| `GET /api/mobile/connect/sessions` | Session panneau | `{"records":[{"id":"…","deviceId":"…","name":"…","platform":"…","expiresAt":"…"}]}`. |
| `DELETE /api/mobile/connect/sessions/:id` | Session panneau + CSRF | `{"ok":true}`; credential et session mobile révoqués. |
| `GET /api/mobile/connect/web-session` | Token mobile dans `Authorization` | Établit le cookie `dk_mobile_session` puis redirige vers `/`. |
| `POST /api/mobile/connect/revoke` | Token mobile dans `Authorization` | Aucune charge utile; `{"ok":true}` et credential révoqué. |
| `GET /mobile/connect/approve` | Public | Redirige vers `/mobile/connect/enroll?requestId=…`. |
| `GET /mobile/connect/legacy-approve` | Compatibilité du parcours mobile | Redirection/page de transition; ne retourne pas de credential. |
| `POST /mobile/connect/authorize` | Session admin + `security:write` + CSRF, même origine | `{"requestId":"…","state":"approved"}` ou `state:"refused"`. |

`GET /api/mobile/connect/status`, `POST .../exchange`, demandes expirées,
refusées ou déjà consommées peuvent renvoyer `MOBILE_REQUEST_NOT_FOUND`,
`MOBILE_REQUEST_NOT_APPROVED`, `MOBILE_REQUEST_EXPIRED` ou
`MOBILE_CREDENTIAL_REQUIRED` avec le format d'erreur commun.

## Exploitation, supervision, alertes et audit

`desktopMonitor` signifie le token dédié `Authorization: DesktopMonitor …`;
sinon la permission nommée est exigée. Les routes de mutation sont soumises à
CSRF si l'identité est une session panneau.

| Méthode et route | Accès | Requête / succès |
| --- | --- | --- |
| `GET /api/about` | `dashboard:read` | Métadonnées produit/release; objet `repositoryUrl`, release, statistiques et mainteneurs. |
| `GET /api/settings` | Public | Configuration non secrète (`instanceName`, `locale`, `timeZone`, `capabilities`) de l’instance par défaut; secret OIDC/SMTP non retourné. |
| `GET /api/activity` | `dashboard:read` | `{"records":[…]}` activité récente. |
| `GET /api/monitoring/system-usage` | `DesktopMonitor` ou `operations:read` | Mesures CPU/mémoire/réseau; exemple réel de champs : `{"process":{"…":…},"system":{"…":…}}`. |
| `GET /api/monitoring/fleet` | `DesktopMonitor` ou `operations:read` | État agrégé du parc; données écrans/heartbeat. |
| `GET /api/monitoring/connected-clients` | `DesktopMonitor` ou `operations:read` | `{"records":[…]}` clients connus/connectés. |
| `GET /api/monitoring/connected-users` | `DesktopMonitor` ou `operations:read` | `{"records":[…]}` utilisateurs connectés. |
| `GET /api/ops/sla` | `operations:read` | Indicateurs de disponibilité/heartbeat selon fenêtre de calcul. |
| `GET /api/alerts/config` | `operations:read` | Configuration seuils/temporisations d'alerte. |
| `PUT /api/alerts/config` | `alerts:write` + CSRF | `{"offlineAfterSeconds":300,"storageWarningPercent":85}`; retourne la configuration mise à jour. |
| `GET /api/alerts` | `alerts:read` | Liste des alertes de l'instance. |
| `DELETE /api/alerts/:alertId` | `alerts:write` + CSRF (session) | Masque l'alerte de l'instance; `{"removed":true}`. Une alerte générée est supprimée définitivement quand son problème source disparaît. |
| `POST /api/alerts/:alertId/ack` | `alerts:write` + CSRF | Body vide ou body accepté par handler; marque l'alerte acquittée. |
| `POST /api/alerts/:alertId/silence` | `alerts:write` + CSRF | Body selon l'action silence; marque l'alerte silencieuse. |
| `POST /api/alerts/:alertId/resolve` | `alerts:write` + CSRF | Body selon l'action; clôt l'alerte. |
| `GET /api/logs` | `logs:read` | Query de pagination/filtrage; `{"records":[…],"meta":{…}}`. |
| `POST /api/logs` | Session panneau ou Device token + CSRF si session | `{"level":"info","source":"player","message":"Lecture démarrée","context":{}}`; HTTP 201 `{"record":{…}}`. Les entrées Device sont liées à l’écran authentifié et les champs sensibles sont masqués. |
| `DELETE /api/logs` | `maintenance:write` + CSRF | Purge les logs de l’instance; retourne `{"removed":true,"result":{…}}`. |
| `GET /api/audit` | `security:read` | Query de pagination/filtrage; `{"records":[…],"meta":{…}}`. |
| `GET /api/system/kv/:key` | Session/credential autorisé par la permission propre à la clé | Pour les clés autorisées `instance.general`, `instance.broadcast`, `instance.security`, `alerts.config`, `storage.policy`; retourne `{"key":"…","value":{…}}`. |
| `PUT /api/system/kv/:key` | Permission propre à la clé + CSRF si session | Body = objet de configuration (pas d’enveloppe `value`); retourne `{"key":"…","value":{…}}`. |
| `PUT /api/storage/policy` | `maintenance:write` + CSRF | `{"maxUploadBytes":10485760,"quotaBytes":1073741824,"retentionDays":30}`; retourne `{"policy":{…}}`, quota >= taille max. |
| `POST /api/storage/clear-cache` | `maintenance:write` + CSRF | Body vide; retourne `{"cleared":true}`. |
| `GET /api/downloads` | Session, credential mobile ou Device token avec contexte d’instance | `{"records":[…]}` métadonnées de téléchargement de l’instance. |
| `POST /api/system/update/check` | `update:read` **ou** `update:write` | Body vide; état/version de mise à jour vérifiés. |
| `GET /api/system/update/status` | `update:read` ou `update:write` | État courant du contrôle update. |
| `GET /api/system/update/state` | `update:read` ou `update:write` | État persistant du processus d'installation/rollback. |
| `POST /api/system/update/apply` | `update:write` + CSRF | Lance l'application de mise à jour supportée; résultat/état d'exécution. |
| `POST /api/system/update/execute` | `update:write` + CSRF | Lance l'étape d'exécution disponible; résultat/état d'exécution. |
| `POST /api/system/update/rollback` | `update:write` + CSRF | Lance le rollback si supporté; résultat/état d'exécution. |

`instance.general` accepte `logoBanner: {"enabled":true,"logos":[{"assetId":"<UUID>","position":0}]}`. Les IDs doivent référencer des images prêtes appartenant à l’instance active ; les doublons, positions dupliquées et listes de plus de 50 logos sont refusés. Une mise à jour des autres champs généraux qui omet `logoBanner` conserve la valeur enregistrée.

Les actions update et les alertes ont des états dépendant de l'environnement;
une réponse favorable ne signifie pas qu'un binaire, une plateforme ou une
configuration externe est disponible. Les fonctions d'installation gérée sont
désactivées par défaut (`DK_UPDATE_INSTALL_ENABLED=false`).

## Rapports opérationnels

Ces routes appartiennent à `server/modules/operations/reports.ts`. Les secrets
SMTP sont chiffrés au repos et jamais renvoyés dans leur forme claire.

| Méthode et route | Accès | Requête / succès / erreurs |
| --- | --- | --- |
| `GET /api/ops/reports/smtp` | `maintenance:read` | `{"configured":false,"config":null}` ou config publique avec `hasPassword`. |
| `PUT /api/ops/reports/smtp` | `maintenance:write` + CSRF | Configuration SMTP; `password` facultatif, `clearPassword` pour l'effacer; retourne config publique et `hasPassword`. Username sans mot de passe : `400 SMTP_PASSWORD_REQUIRED`. |
| `POST /api/ops/reports/smtp/test` | `maintenance:write` + CSRF | `{"recipient":"ops@example.test"}`; retourne `{"sent":true}`. Échec transport : 502 `SMTP_TEST_FAILED`. |
| `GET /api/ops/reports/subscription` | `maintenance:read` | `{"subscription":null}` ou abonnement configuré. |
| `PUT /api/ops/reports/subscription` | `maintenance:write` + CSRF | Abonnement selon `reportSubscriptionSchema` (`enabled`, `frequency`, `format`, `recipients`, etc.); retourne `{"subscription":{…}}`. SMTP manquant quand activé : 409 `SMTP_NOT_CONFIGURED`; doublons : 400. |
| `GET /api/ops/reports/history` | `maintenance:read` | Query `limit` 1–100 (défaut 20), `offset`; `{"records":[…],"meta":{"limit":20,"offset":0,"total":0}}`. |
| `POST /api/ops/reports/:id/retry` | `maintenance:write` + CSRF | Aucune charge utile; relance uniquement un envoi échoué admissible; succès retourne l'enregistrement résultant. |

## Clients relais Player

| Méthode et route | Accès | Requête / succès |
| --- | --- | --- |
| `POST /api/player/relay/clients` | Device token du Player relais | `{"clientId":"<16+ caractères>","name":"Salle conférence","os":"android"}`; HTTP 201/200 `{"client":{"id":"…","name":"…","os":"…","status":"online"},"clientToken":"<secret>"}`. Le token n'est remis à la création/rotation que dans la réponse. |
| `POST /api/player/relay/clients/:id/heartbeat` | Device token du Player parent + token client relais | `{"token":"<clientToken>","status":"online"}` (`online` ou `degraded`); `{"accepted":true}`. |
| `GET /api/player/relay/clients` | `screens:read` | Query pagination; `{"records":[…],"meta":{…}}`. Les tokens ne sont pas inclus. |
| `DELETE /api/player/relay/clients/:id` | `screens:write` + CSRF si session | `{"revoked":true}`; le token est invalidé. |

## Routes historiques explicitement retirées

Ces routes sont bien enregistrées, mais ne sont pas des API utilisables :
elles répondent toutes `410 LEGACY_ROUTE_RETIRED`, sans authentification
fonctionnelle ni effet de bord. Migrer vers le nouveau protocole (notamment
pairing Player sous `/api/player/pair/*`).

| Méthode et route | Remplacement |
| --- | --- |
| `GET /api/system/sync-stream` | WebSocket `GET /ws/system-sync` (session). |
| `POST /api/screens/pair/claim` | `POST /api/player/pair/claim`. |
| `POST /api/player/pair/start` | `POST /api/player/pair/init`. |
| `POST /api/screens/register` | Création/admin du screen puis pairing sécurisé V2. |
| `POST /api/screens/heartbeat` | `POST /api/player/heartbeat` avec Device token. |
| `GET /api/screens/bootstrap` | `GET /api/player/bootstrap` avec Device token. |
| `POST /api/player/enroll` | `POST /api/player/pair/init` puis `/claim`. |

## Périmètre et limites de cette référence

L'inventaire des méthodes et chemins ci-dessus comprend les routes centrales,
les routes des modules, les routes de ressources enregistrées dynamiquement,
les rapports et le WebSocket. Les exemples à chevrons sont explicitement
illustratifs et ne sont pas des secrets réels. Certaines réponses complexes
(snapshot complet layout/contexte Player, données de monitoring, objets
internes de logs/alertes, traitement OAuth et actions d'installation) sont
décrites par leur forme/famille plutôt que par une charge utile intégrale :
elles varient selon les données de l'instance et l'état runtime. Pour ces
contrats détaillés, les handlers source et schémas Zod cités en tête sont la
source de vérité; `GET /api/openapi.json` ne les décrit pas. Aucune route
historique V1 qui n'est pas enregistrée par le backend courant n'est incluse.
