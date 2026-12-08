# Troubleshooting

## Login or 403

Confirm initialization, account status, password, cookies, clock, and CSRF
token. Re-login obtains a fresh session.

## Player offline

Check network, heartbeat, server clock, pairing/revocation state, and Device
authorization. Re-pair only after removing stale credentials.

## Media unavailable

Check MIME/size/quota, asset existence, playlist/published snapshot references,
and blob permission. Standard upload is active; transformed import is disabled.

## Calendar conflict

Reload the meeting, inspect server/current and submitted versions, then retry
with `expectedVersion` explicitly. Do not overwrite silently.

## API 503

Check database and storage/import directories, readiness, logs, and process
startup.

## Layout unavailable

This is an intentional current limitation. Use Message express or playlists;
do not claim that Layout editing is operational.
