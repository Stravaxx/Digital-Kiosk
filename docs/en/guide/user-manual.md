# User manual

This manual describes the current Digital Kiosk V2 operator workflow.
Navigation is permission-dependent; hidden menu items do not replace server
authorization.

## 1. Installation and first access

1. Start the application using the [installation guide](./installation).
   Local development normally uses `http://127.0.0.1:4173`.
2. Open `/login`. If the instance is uninitialized, create the first
   administrator. Keep the password outside repositories and shell history.
3. Open **Settings > General** to set instance name, locale, and timezone.
4. Confirm database and storage readiness. A readiness failure must be fixed
   before operating the kiosk.
5. The optional interactive tour is available from **About**.

## 2. Dashboard

The dashboard summarizes online, offline, and pending screens, recent
activity, upcoming events, alerts, and shortcuts. If the API is unavailable,
refresh after network/server recovery. Use Screens, Logs, and Alerts for
authoritative details.

## 3. Rooms

Create rooms in **Rooms**, open a room to edit it, and delete it only after
removing dependent references. A room used by a meeting cannot be deleted.
Assign rooms to screens for calendar and group behavior.

## 4. Screens and Player pairing

1. Start pairing on the Player. It generates a device ID, persistent public
   key, ticket, and eight-digit PIN.
2. Open **Screens** and process the pairing request, or enter/lookup the PIN
   as supported. See [Player pairing](./player-pairing).
3. Approve the ticket and assign a screen name and room.
4. Check the Player status and send a reload command if needed.

Never publish device tokens or pairing secrets in screenshots, tickets, or
shell history. An expired or revoked PIN must be started again.

## 5. Media

Upload files in **Media**. Check accepted MIME types, maximum upload size, and
storage quota. `STORAGE_QUOTA` means the quota is exhausted;
`FILE_TOO_LARGE` means the effective upload limit was exceeded;
`ASSET_IN_USE` means the asset is still referenced.

The transformed import route is currently disabled. Use standard uploads.
Delete media only after removing playlist, announcement, and express-content
references.

## 6. Playlists

Create a playlist, add allowed items, order and configure them, then choose
screen or group targets. Publishing creates a snapshot delivered to Players.
Edits to a draft do not update the existing published snapshot until it is
published again. Unpublish removes Player availability.

## 7. Calendar

Create an event with a room, title, start/end, and relevant fields. The List,
Day, Week, and Month views provide different inspection modes. Multi-day
events occupy every covered date in Month view.

Concurrent edits use optimistic versions. Reload after a
`MEETING_VERSION_CONFLICT`, decide explicitly which version to keep, and retry
with the server's `expectedVersion`; never overwrite silently.

## 8. Express messages and announcements

In **Message express**, enter temporary text, select existing media or a
playlist, and publish. It temporarily replaces normal content. Unpublish or
remove the source to restore the previous content.

Announcements include title, message, priority, offset-aware ISO start/end,
target screens/groups, and enabled state. Edits remain drafts until published.

## 9. Layouts: current status

**Layout creation and editing are unavailable in the current panel.** Direct
Layout routes/pages show the work-in-progress state and must not be described
as an operational feature. Use playlists and Message express for available
content workflows. API layout routes exist for integrations but are not a
ready operator workflow.

## 10. Templates

Template availability depends on the installed implementation. Do not assume
that a displayed template can be edited or published if no create/edit action
is available.

## 11. Settings

Review General, playback, storage, alerts, access, and federation settings:

- instance name, locale, timezone;
- available playback and transition behavior;
- maximum upload size, quota, retention;
- offline, storage, and CPU alert thresholds;
- users, custom roles, groups, and permissions;
- OIDC provider, callback, discovery/configuration values, and role mapping.

Do not enable OIDC until callback URLs and provider certificates/clients are
verified. Public settings never return secret OIDC values.

## 12. Users, roles, groups, and OIDC

Create accounts through the administration flow and assign built-in or custom
roles. Permission families include `dashboard`, `screens`, `rooms`, `meetings`,
`assets`, `playlists`, `layouts`, `operations`, `alerts`, `logs`,
`maintenance`, `security`, and `update`. Revoke unnecessary mobile sessions.

OIDC is an optional federated login flow. For provider errors, verify client
and callback configuration, clock, provider logs, and the federated failure
state without exposing secrets.

## 13. Logs, audit, and alerts

Filter **Logs** by level, source, and time; inspect diagnostic context without
publishing tokens. **Audit** records sensitive operations. Operators with
`alerts:write` can acknowledge, silence, or resolve alerts. Source alerts may
be removed automatically when their condition ends.

## 14. Updates

The About/Update pages check release status. Automatic installation and
rollback are unavailable by default. A successful API check does not prove
that an installer, binary, or platform integration exists.

## 15. Backup, restore, and permissions

Before a sensitive operation:

- stop or restrict writes;
- create a verifiable SQLite/snapshot backup;
- verify file and directory permissions;
- record version, timestamp, and operator;
- test restoration separately before use.

Run `npm run commands` to list database commands, including `database backup`,
`database restore`, `database migrate`, and `database status`.

## 16. Troubleshooting

- Login fails: verify initialization, account status, password, cookies, clock.
- `403 CSRF`: obtain `/api/auth/csrf` or log in again.
- Player offline: check Device token, network, clock, heartbeat, and revocation.
- Missing media: check format, quota, permissions, playlist/publication
  references, and blob access.
- Calendar conflict: reload and resolve the version explicitly.
- API `503`: check database, storage/import directories, and readiness.
- Layout unavailable: expected limitation; use Message express or playlists.

For implementation details, use [API reference](/en/reference/api),
[troubleshooting](/guide/troubleshooting), and [screen pairing](./player-pairing).
