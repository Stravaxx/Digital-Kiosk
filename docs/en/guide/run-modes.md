# Run modes

## Development

Run the combined server/panel process with `npm run dev`, or start the API and
frontend separately if the local scripts support it. The API health route is
the readiness check.

## Production

Build with `npm run build`, then run the production start script. Verify
migrations and storage paths first.

## Player

The standalone Player uses its own dev/preview process and backend loopback.
Use `clients/player` scripts rather than an obsolete `/player` route on the
admin server.
