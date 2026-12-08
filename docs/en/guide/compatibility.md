# Compatibility

V2 uses the `/api/player/pair/*` and `/api/player/*` routes with Device tokens.
Legacy routes are retired with `410 LEGACY_ROUTE_RETIRED`.

Do not send `X-API-Key`, legacy `/screens/register`, `/screens/heartbeat`,
`/screens/bootstrap`, or old pairing payloads. Migration is by route replacement
and cryptographic key/token renewal, not by replaying V1 requests.
