# Digital Kiosk V2 API Reference

This catalog describes the routes registered by the active backend:
`server/app.ts`, `server/modules/**/routes.ts`, and
`server/modules/operations/reports.ts`. It is derived from the implementation
and the Zod contracts in `packages/contracts/src/index.ts`. Historical V1
routes are not active contracts.

## Conventions, authentication, and errors

The administration origin is normally `http://127.0.0.1:4173` in development;
`PORT` or the standalone deployment origin controls the final address.
JSON responses are not wrapped in a common `{ "ok": true }` envelope unless
the route explicitly defines that shape.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The submitted data is invalid.",
    "requestId": "REQUEST_ID",
    "fieldErrors": { "name": "Required" }
  }
}
```

Common status/code combinations are `400 VALIDATION_ERROR`,
`401 AUTH_REQUIRED` or `DEVICE_AUTH_REQUIRED`, `403 FORBIDDEN`,
`403 CSRF_REQUIRED`/`CSRF_INVALID`, `404 ROUTE_NOT_FOUND`,
`409` for state, version, quota, or conflict errors,
`410 LEGACY_ROUTE_RETIRED`, `413 FILE_TOO_LARGE`, `429 RATE_LIMITED`,
`500 INTERNAL_ERROR`, and `503` for readiness failures. Route handlers may
return more specific codes.

### Identity modes

- **Panel session:** HttpOnly `dk_session` cookie obtained by login or the
  OIDC callback. Mutations require `X-CSRF-Token`; browsers must use
  `credentials: "include"`.
- **Mobile credential:** a local Ed25519 key in the Manager with signed
  `X-DK-Mobile-*` proof headers. Mobile Bearer credentials are not accepted.
  Permissions are restricted to the approved credential scopes.
- **Player:** `Authorization: Device [deviceToken]`. This identity allows only
  Player routes and media referenced by the authenticated screen.
- **Desktop supervision:** `Authorization: DesktopMonitor [token]` on the
  compatible monitoring routes when `DESKTOP_MONITOR_TOKEN` is configured.
- Do not send `X-API-Key`; it is not a V2 authentication mechanism.

All values in angle brackets are placeholders. Session mutations require
CSRF except bootstrap, login, password-reset, Player-pairing, and Player
protocol endpoints that are explicitly exempt.

### Executable health example

```bash
curl -i http://127.0.0.1:4173/api/health
```

```json
{
  "ok": true,
  "service": "digital-kiosk-api",
  "version": "2.0.0",
  "time": "2026-11-07T16:30:00.000Z"
}
```

## Health and runtime

| Method and route | Access | Request | Success |
| --- | --- | --- | --- |
| `GET /api/health` | Public | None | `{"ok":true,"service":"digital-kiosk-api","version":"…","time":"…"}` |
| `GET /api/readiness` | Public | None | `{"ready":true,"database":true,"storage":true}`; `503` when database or import storage is not ready |
| `GET /api/openapi.json` | Public | None | Minimal OpenAPI 3.1 document with `info`, `servers`, and `paths`; route objects are empty and are not detailed schemas |
| `GET /ws/system-sync` | Valid panel session | WebSocket upgrade | Initial `{"type":"connected","version":1,"serverTime":"…","requestId":"…"}`; periodic ping, closes if pong is absent |

## Authentication, instances, users, roles, and groups

`security:read` and `security:write` grant the corresponding administration
operations. User and instance administration also requires a panel session;
an API credential scope alone is not sufficient where the table says session.

| Method and route | Access | Request | Success |
| --- | --- | --- | --- |
| `GET /api/auth/status` | Public | None | `{"initialized":true,"instanceName":"…"}` |
| `GET /api/auth/oidc` | Public; OIDC enabled | None | Redirect to provider; disabled `404 OIDC_DISABLED`; unavailable provider redirects `/login?federated=unavailable` |
| `GET /api/auth/oidc/callback` | Public; signed OIDC flow cookie | Provider parameters | Redirect after login; failures redirect `/login?federated=failed` |
| `POST /api/auth/bootstrap` | Local loopback in development or `X-DK-Bootstrap-Secret` in production; before first account | `{"username":"admin","password":"[12+ characters]","displayName":"Administrator","instanceName":"Kiosk","locale":"en","timeZone":"Europe/Paris"}` | `201 {"user":{…}}`; no session is opened |
| `POST /api/auth/login` | Public; rate-limited | `{"username":"admin","password":"[password]"}` | `{"user":{…},"csrfToken":"[token]","expiresAt":"…"}` and `dk_session` cookie |
| `GET /api/auth/session` | Panel session or mobile credential | None | `{"user":{…},"federated":false}` |
| `GET /api/auth/instances` | Panel session | None | `{"records":[{"id":"[UUID]","name":"Kiosk","role":"admin","active":true}]}` |
| `POST /api/auth/instances/:instanceId/activate` | Instance member; session + CSRF | `instanceId`; empty body | `{"activeInstanceId":"[UUID]","csrfToken":"[new-token]"}` |
| `POST /api/auth/instances` | Panel `security:write`; admin role | `{"name":"Secondary kiosk"}` | `201 {"instance":{…},"membership":{"username":"admin","role":"admin"}}` |
| `POST /api/auth/instances/:instanceId/members` | Panel session; target-instance admin | `{"username":"operator","role":"operator","permissions":[],"groupIds":[]}` | `201 {"user":{…}}` |
| `DELETE /api/auth/instances/:instanceId/members/:username` | Panel session; target-instance admin | Path parameters | `{"removed":true}`; refuses last admin and self-removal with `409` |
| `PUT /api/auth/profile` | Session + CSRF | `{"displayName":"Operator","locale":"en"}`; password change adds `currentPassword` and 12-character-minimum `password` | `{"user":{…,"federated":false},"sessionInvalidated":false}`; password change sets `true` |
| `POST /api/auth/users/:username/password-reset` | Panel `security:write` | None | `{"resetUrl":"…","expiresAt":"…"}`; treat link as secret |
| `POST /api/auth/password-reset/complete` | Public; single-use token | `{"token":"[reset token]","password":"[new 12+ character password]"}` | `{"reset":true}` |
| `GET /api/auth/csrf` | Public or authenticated | None | `{"csrfToken":"[token]"}`; empty string without valid session |
| `POST /api/auth/logout` | Optional session; CSRF if present | None | `{"ok":true}`; removes session cookies, may include OIDC logout URL |
| `GET /api/auth/permissions` | `security:read` | None | `{"roles":[{"role":"admin","name":"admin","permissions":[…],"custom":false}]}` |
| `POST /api/auth/roles` | Panel `security:write` + CSRF | `{"id":"operator-plus","name":"Operator+","permissions":["screens:read"]}` | `201 {"role":{…}}` |
| `PUT /api/auth/roles/:id` | Panel `security:write` + CSRF | Same fields without `id` | `{"role":{…}}` |
| `DELETE /api/auth/roles/:id` | Panel `security:write` + CSRF | Path parameter | `{"removed":true}`; assigned role conflict `409` |
| `GET /api/auth/users` | Panel `security:read` | None | `{"records":[{"username":"operator",…}]}` |
| `POST /api/auth/users` | Panel `security:write` + CSRF | `{"username":"operator","password":"[12+ characters]","displayName":"Operator","role":"operator","permissions":[],"groupIds":[]}` | `201 {"user":{…}}` |
| `PUT /api/auth/users/:username` | Panel `security:write` + CSRF | Any of `displayName`, `password`, `role`, `permissions`, `groupIds`, `disabled` | `{"user":{…}}` |
| `DELETE /api/auth/users/:username` | Panel `security:write` + CSRF | Path parameter | `{"removed":true}`; last-admin protections apply |
| `GET /api/auth/api-keys` | Panel `security:read` | None | `{"records":[…]}`; secret values are never reissued |
| `POST /api/auth/api-keys` | Panel `security:write` + CSRF | `{"ownerId":"integration","scopes":["screens:read"],"expiresAt":"2026-12-01T00:00:00.000Z"}` | `201 {"credential":{…},"token":"[store once]"}` |
| `DELETE /api/auth/api-keys/:id` | Panel `security:write` + CSRF | Path parameter | `{"revoked":true}` |

**Groups:** `GET /api/auth/groups`, `GET /api/auth/groups/:id`,
`POST /api/auth/groups`, and `DELETE /api/auth/groups/:id` require
`security:read` or `security:write` and session CSRF for mutations. Create with
`{"name":"Operations","data":{"description":"Operations team","permissions":["screens:read"]}}`.
Group responses use `{"record":{…}}`, `{"records":[…],"meta":{…}}`, or
`{"removed":true}`.

## Layouts, playlists, and templates

These collections share a generic resource handler.

| Method and route | Access | Request and success |
| --- | --- | --- |
| `GET /api/layouts` | `layouts:read` | Optional `limit` 1–200 (50), `offset`, `search`; `{"records":[…],"meta":{…}}` |
| `GET /api/layouts/:id` | `layouts:read` | `{"record":{…}}` |
| `POST /api/layouts` | `layouts:write` + CSRF | `{"id":"[optional UUID]","name":"Lobby","data":{…},"version":1}`; `201` for create or `200` for update; submitted version must match |
| `DELETE /api/layouts/:id` | `layouts:write` + CSRF | `{"removed":true}` |
| `POST /api/layouts/:id/publish` | `layouts:write` + CSRF | Publishes validated snapshot; `{"record":{…}}` |
| `GET /api/playlists` | `playlists:read` | Pagination; `{"records":[…],"meta":{…}}` |
| `GET /api/playlists/:id` | `playlists:read` | `{"record":{…}}` |
| `POST /api/playlists` | `playlists:write` + CSRF | `{"name":"Lobby","data":{"items":[…],"screenIds":["[UUID]"],"groupIds":["[UUID]"],"state":"draft"}}`; targets must be in active instance |
| `POST /api/playlists/:id/publish` | `playlists:write` + CSRF | `{"record":{…,"publishedData":{…},"publishedAt":"…"}}` |
| `POST /api/playlists/:id/unpublish` | `playlists:write` + CSRF | Removes snapshot and makes playlist unavailable to Players |
| `DELETE /api/playlists/:id` | `playlists:write` + CSRF | `{"removed":true}` |
| `GET /api/templates` | `layouts:read` | Pagination/search; `{"records":[…],"meta":{…}}` |
| `GET /api/templates/:id` | `layouts:read` | `{"record":{…}}` |
| `POST /api/templates` | `layouts:write` + CSRF | `{"name":"Template","data":{…}}`; `201/200 {"record":{…}}` |
| `DELETE /api/templates/:id` | `layouts:write` + CSRF | `{"removed":true}` |

Layout creation and editing are **currently unavailable in the administration
panel**, despite the resource and rendering infrastructure. Use the API
catalog only for implementation integration and do not present these routes as
an available operator workflow.

## Announcements and express replacement

Announcements require `assets:read`/`assets:write` and active-instance targets.
Mutations require CSRF.

| Method and route | Success / notable error |
| --- | --- |
| `GET /api/announcements` | `{"records":[…],"meta":{…}}` |
| `POST /api/announcements` | `201/200 {"record":{…}}` |
| `POST /api/announcements/:id` | Replaces identified draft; optional optimistic `version`; stale conflict `409` |
| `DELETE /api/announcements/:id` | `{"removed":true}` |
| `POST /api/announcements/:id/publish` | Publishes snapshot |
| `POST /api/announcements/:id/unpublish` | Removes published snapshot |
| `GET /api/content/replacement` | `assets:read`; `{"record":{"message":"","sourceType":"media","sourceId":"","publishedAt":null}}` |
| `POST /api/content/replacement/publish` | `assets:write` + CSRF; `{"message":"…","sourceType":"media","sourceId":"[asset UUID]"}` or a playlist source; returns published record |

Announcement data includes title (1–180 chars), message (1–2,000),
priority `normal|high|urgent`, offset-aware ISO start/end dates, and at least
one target in `screenIds` or `groupIds`. End must be after start. The Player
receives it when published/enabled and currently within its window.

## Rooms, calendar, and metrics

| Method and route | Access and request | Success |
| --- | --- | --- |
| `GET /api/rooms` | `rooms:read`; pagination/search | `{"records":[…],"meta":{…}}` |
| `POST /api/rooms` | `rooms:write` + CSRF; complete `RoomInput` | `201/200 {"record":{…}}`; create or update by `id` |
| `PUT /api/rooms/:id` | `rooms:write` + CSRF; complete `RoomInput` | `{"record":{…}}` |
| `DELETE /api/rooms/:id` | `rooms:write` + CSRF | `{"removed":true}`; `409 ROOM_IN_USE` if meeting references it |
| `GET /api/meetings` | `meetings:read`; `from`, `to`, `roomId`, `status`, `search`, pagination | `{"records":[…],"meta":{…}}` |
| `POST /api/meetings` | `meetings:write` + CSRF; `MeetingInput`; updates require `expectedVersion` | `201/200 {"record":{…}}`; explicit conflicts include current/submitted details |
| `DELETE /api/meetings/:id` | `meetings:write` + CSRF | `{"removed":true}` |
| `GET /api/metrics/rooms/usage` | `rooms:read`; optional paired `from`/`to`, `roomId`, search/pagination | Room event counts and duration totals |

Meeting conflict codes are `MEETING_VERSION_REQUIRED` and
`MEETING_VERSION_CONFLICT`. The client must show the server and submitted
versions and retry only after the operator chooses how to resolve it.

## Media and storage

| Method and route | Access | Request / success / errors |
| --- | --- | --- |
| `GET /api/assets` | `assets:read` | Pagination/search; `{"records":[…],"meta":{…}}` |
| `POST /api/assets` | `assets:write` + CSRF | `multipart/form-data`, one or more `files`; `201 {"records":[…]}` |
| `POST /api/assets/import` | `assets:write` + CSRF | Disabled; `410 IMPORT_TRANSFORM_UNAVAILABLE`; use standard upload |
| `GET /api/assets/:id/blob` | Panel `assets:read` or authorized Device token | Binary response; 404 missing; 403 unauthorized |
| `DELETE /api/assets/:id` | `assets:write` + CSRF | `{"removed":true}`; `409 ASSET_IN_USE` |
| `GET /api/storage/stats` | `operations:read` or `assets:write` | Usage, quota, upload limit, categories and available disk capacity |
| `GET /api/storage/policy` | `operations:read` | Effective policy, including `"storage":"local"` |

Upload example:

```bash
curl -X POST http://127.0.0.1:4173/api/assets \
  -H 'Authorization: Bearer REAL_ACCESS_TOKEN' \
  -H 'X-CSRF-Token: CSRF_TOKEN' \
  -F 'files=@/path/to/image.jpg'
```

Browser sessions send the session cookie and CSRF token instead.
`FILE_TYPE_REJECTED`, `STORAGE_QUOTA`, and `FILE_TOO_LARGE` are the notable
rejection codes.

## Screens, pairing, and Player protocol

Screen reads require `screens:read`; writes require `screens:write`. Session
mutations require CSRF. Open pairing routes are rate-limited.

| Method and route | Access / request | Success |
| --- | --- | --- |
| `GET /api/screens` | `screens:read`; filters `limit`, `offset`, `search`, `status`, `roomId` | `{"records":[…],"meta":{…}}` |
| `GET /api/screens/:id` | `screens:read` | `{"record":{…},"pendingCommands":0}` |
| `POST /api/screens` | `screens:write`; `screenSchema` | `201/200 {"record":{…}}` |
| `PUT /api/screens/:id` | `screens:write`; `screenUpdateSchema` | `{"record":{…}}` |
| `POST /api/screens/:id/transfer` | Session `screens:write`; `{"targetInstanceId":"[UUID]"}`; actor admin of both instances | `{"record":{…}}`; identity/token and pending commands invalidated |
| `DELETE /api/screens/:id` | `screens:write` | `{"removed":true}` |
| `POST /api/screens/:screenId/command` | Session `screens:write`; `{"command":"reload","payload":{},"idempotencyKey":"[16+ characters]"}` | `202 {"command":{…},"replayed":false}` |
| `POST /api/screens/commands/bulk` | Session `screens:write`; 1–200 screen IDs and idempotency key | `202 {"records":[…]}` |
| `POST /api/screens/rotate-token/bulk` | Session `screens:write`; screen IDs and idempotency key | `202 {"records":[…]}` |
| `POST /api/player/pair/init` | Public, rate-limited; `{"deviceId":"[16+ chars]","deviceName":"Lobby","platform":"linux","publicKey":"[public key]"}` | `201 {"ticketId":"[UUID]","pin":"[8 digits]","nonce":"[secret]","expiresAt":"…"}` |
| `GET /api/player/pair/status` | Public; required `ticketId` and `nonce` | `{"ticket":{…}}`; wrong nonce `404` |
| `GET /api/player/pair/requests` | `screens:write` | `{"records":[…]}` pending requests |
| `POST /api/player/pair/lookup` | `screens:write`; `{"pin":"[8 digits]"}` | `{"ticket":{…}}`; expired/wrong PIN `404 PAIR_NOT_FOUND` |
| `POST /api/player/pair/approve` | `screens:write`; ticket, screen name, optional room/layout | `{"ticket":{…},"screen":{…}}` |
| `POST /api/player/pair/claim` | Public; signed pairing proof and nonce | `201 {"deviceToken":"[secret]","screenId":"[UUID]"}` |
| `POST /api/player/pair/revoke` | `screens:write`; `{"ticketId":"[UUID]"}` | `{"revoked":true}` |
| `GET /api/player/authorize` | Device token | Authorization state and screen |
| `GET /api/player/bootstrap` | Device token | Screen, layout, replacement, announcements, broadcast, retention, server time, contract |
| `GET /api/player/context` | Device token | Rooms, meetings, groups, playlists, logo banner, server time; visibility filtered |
| `POST /api/player/diagnostics` | Device token; 1–20 diagnostic entries | `202 {"accepted":1}` |
| `POST /api/player/renew-challenge` | Device token | `201` challenge id, nonce, device/screen id, expiry |
| `POST /api/player/rotate-token` | Device token and persistent-key proof | `201 {"deviceToken":"[new secret]","screenId":"[UUID]","previousTokenRevoked":true}` |
| `POST /api/player/heartbeat` | Device token; heartbeat schema | Accepted state, pending commands, replacement, announcements, broadcast, logo banner |
| `POST /api/player/command-ack` | Device token; command id, success, result | `{"accepted":true}` |

Pairing proof signs `ticketId.nonce.deviceId`; renewal signs
`challengeId.nonce.deviceId.screenId`. Challenges expire after two minutes and
are single-use. Never log or share tokens, PINs, or challenges.

The standalone read-only browser display listens on `4176` by default
(`PLAYER_DISPLAY_PORT`/`PLAYER_DISPLAY_HOST`) at
`http://PLAYER_ADDRESS:4176/display`. It never exposes the device token.

## Mobile authorization and sessions

The mobile flow uses request, administrator approval, and one-time exchange.
Status polling sends `X-Mobile-Poll-Token`.

| Method and route | Request/access | Success |
| --- | --- | --- |
| `GET /api/mobile/connect/auth` | Public | `{"version":2,"authorization":"Ed25519-Signature","flow":"poll-and-exchange","tokenReturnedOnce":true}` |
| `POST /api/mobile/connect/init` | Ed25519 proof; device id/name/platform/client version/public key | `201 {"requestId":"[UUID]","expiresAt":"…"}` |
| `GET /api/mobile/connect/status?requestId=[UUID]` | Ed25519 proof | Pending or approved state |
| `GET /api/mobile/connect/requests` | `security:write` | `{"records":[…]}` |
| `POST /api/mobile/connect/approve` | `security:write` + CSRF; approved boolean | Approved/refused state |
| `POST /api/mobile/connect/exchange` | Ed25519 proof; request id | `201` signature credential and account/instance scope |
| `POST /api/mobile/connect/rotate` | Current Ed25519 mobile credential | New credential ID, invalidates old |
| `GET /api/mobile/connect/sessions` | Panel session | `{"records":[{"id":"…","deviceId":"…","name":"…","platform":"…","expiresAt":"…"}]}` |
| `DELETE /api/mobile/connect/sessions/:id` | Panel session + CSRF | Revokes mobile credential/session |
| `GET /api/mobile/connect/web-session` | Any request | HTTP 410 `MOBILE_WEB_SESSION_DISABLED`; no browser session |
| `POST /api/mobile/connect/revoke` | Ed25519 mobile credential | Revokes credential |
| `GET /mobile/connect/approve` | Public | Redirect to `/mobile/connect/enroll?requestId=…` |
| `GET /mobile/connect/legacy-approve` | Compatibility redirect/page | No credential |
| `POST /mobile/connect/authorize` | Admin session `security:write` + CSRF | Approved/refused state |

Mobile status/exchange can return `MOBILE_REQUEST_NOT_FOUND`,
`MOBILE_REQUEST_NOT_APPROVED`, `MOBILE_REQUEST_EXPIRED`, or
`MOBILE_CREDENTIAL_REQUIRED`.

## Operations, monitoring, alerts, and audit

`DesktopMonitor` means `Authorization: DesktopMonitor …`; otherwise the named
permission is required.

| Method and route | Access | Request / success |
| --- | --- | --- |
| `GET /api/about` | `dashboard:read` | Product/release metadata, repository, statistics, maintainers |
| `GET /api/settings` | Public | Non-secret instance settings (`instanceName`, locale, timezone, capabilities) |
| `GET /api/activity` | `dashboard:read` | Recent activity |
| `GET /api/monitoring/system-usage` | Desktop monitor or `operations:read` | Process/system CPU, memory, and network data |
| `GET /api/monitoring/fleet` | Desktop monitor or `operations:read` | Aggregated fleet state |
| `GET /api/monitoring/connected-clients` | Desktop monitor or `operations:read` | Known/connected clients |
| `GET /api/monitoring/connected-users` | Desktop monitor or `operations:read` | Connected users |
| `GET /api/ops/sla` | `operations:read` | Availability/heartbeat indicators |
| `GET /api/alerts/config` | `operations:read` | Alert thresholds and delays |
| `PUT /api/alerts/config` | `alerts:write` + CSRF | Updated alert configuration |
| `GET /api/alerts` | `alerts:read` | Instance alerts |
| `DELETE /api/alerts/:alertId` | `alerts:write` + CSRF | Hides alert; resolved when source problem disappears |
| `POST /api/alerts/:alertId/ack` | `alerts:write` + CSRF | Acknowledges alert |
| `POST /api/alerts/:alertId/silence` | `alerts:write` + CSRF | Silences alert |
| `POST /api/alerts/:alertId/resolve` | `alerts:write` + CSRF | Resolves alert |
| `GET /api/logs` | `logs:read` | Filtered/paginated log records |
| `POST /api/logs` | Panel session or Device token; session CSRF | Creates log entry; Device entries stay linked to authenticated screen |
| `DELETE /api/logs` | `maintenance:write` + CSRF | Purges instance logs |
| `GET /api/audit` | `security:read` | Filtered/paginated audit records |
| `GET /api/system/kv/:key` | Permission specific to key | Authorized keys: general, broadcast, security, alert config, storage policy |
| `PUT /api/system/kv/:key` | Key-specific permission + CSRF | Configuration object is the body, not a `value` wrapper |
| `PUT /api/storage/policy` | `maintenance:write` + CSRF | Upload limit, quota, retention; quota must be at least upload limit |
| `POST /api/storage/clear-cache` | `maintenance:write` + CSRF | `{"cleared":true}` |
| `GET /api/downloads` | Panel, mobile, or instance-aware Device token | Instance download metadata |
| `POST /api/system/update/check` | `update:read` or `update:write` | Update/version check |
| `GET /api/system/update/status` | `update:read` or `update:write` | Current update status |
| `GET /api/system/update/state` | `update:read` or `update:write` | Persistent install/rollback process state |
| `POST /api/system/update/apply` | `update:write` + CSRF | Starts supported apply action |
| `POST /api/system/update/execute` | `update:write` + CSRF | Starts available execution step |
| `POST /api/system/update/rollback` | `update:write` + CSRF | Starts rollback when supported |

`instance.general` supports
`logoBanner: {"enabled":true,"logos":[{"assetId":"[UUID]","position":0}]}`.
IDs must reference ready images in the active instance. Duplicate assets,
duplicate positions, and more than 50 logos are rejected. Omission preserves
the stored banner.

Managed update actions are environment-dependent and disabled by default:
`DK_UPDATE_INSTALL_ENABLED=false`. A successful API call does not prove that a
binary or platform installer exists.

## Operational reports

SMTP secrets are encrypted at rest and never returned in clear text.

| Method and route | Access | Request / success / errors |
| --- | --- | --- |
| `GET /api/ops/reports/smtp` | `maintenance:read` | Public config or `{"configured":false,"config":null}` |
| `PUT /api/ops/reports/smtp` | `maintenance:write` + CSRF | SMTP configuration; optional password or `clearPassword`; username without password `400 SMTP_PASSWORD_REQUIRED` |
| `POST /api/ops/reports/smtp/test` | `maintenance:write` + CSRF | `{"recipient":"ops@example.test"}`; `502 SMTP_TEST_FAILED` on transport failure |
| `GET /api/ops/reports/subscription` | `maintenance:read` | Subscription or null |
| `PUT /api/ops/reports/subscription` | `maintenance:write` + CSRF | Report subscription schema; missing SMTP `409 SMTP_NOT_CONFIGURED`, duplicates `400` |
| `GET /api/ops/reports/history` | `maintenance:read` | Limit 1–100, offset; paginated records |
| `POST /api/ops/reports/:id/retry` | `maintenance:write` + CSRF | Retries a failed eligible send |

## Relay Player clients

| Method and route | Access | Request / success |
| --- | --- | --- |
| `POST /api/player/relay/clients` | Parent relay Player Device token | Creates/updates relay client and returns one-time client token |
| `POST /api/player/relay/clients/:id/heartbeat` | Parent Device token + relay client token | `{"token":"[clientToken]","status":"online|degraded"}` |
| `GET /api/player/relay/clients` | `screens:read` | Paginated clients; no tokens |
| `DELETE /api/player/relay/clients/:id` | `screens:write` + session CSRF | Revokes relay client token |

## Explicitly retired legacy routes

Registered compatibility guards return `410 LEGACY_ROUTE_RETIRED` without
authentication effect or side effect. Migrate to the V2 routes shown here.

| Method and route | Replacement |
| --- | --- |
| `GET /api/system/sync-stream` | `GET /ws/system-sync` with panel session |
| `POST /api/screens/pair/claim` | `POST /api/player/pair/claim` |
| `POST /api/player/pair/start` | `POST /api/player/pair/init` |
| `POST /api/screens/register` | Create/administer screen, then use secure V2 pairing |
| `POST /api/screens/heartbeat` | `POST /api/player/heartbeat` with Device token |
| `GET /api/screens/bootstrap` | `GET /api/player/bootstrap` with Device token |
| `POST /api/player/enroll` | `POST /api/player/pair/init`, then `/claim` |

## Scope and limitations

This catalog covers current central, module, dynamic resource, report, relay,
and WebSocket routes. Complex snapshots and runtime-dependent payloads are
described by shape/family rather than exhaustive object bodies. Zod contracts
and source handlers are authoritative. `GET /api/openapi.json` does not expose
the detailed schemas. No unregistered V1 route is included.
