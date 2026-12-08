# Developer handbook

This guide describes the current repository, development commands, and
validation limits. The active backend is Fastify/TypeORM under `server/`;
historical V1 data files and audit notes are not runtime contracts. For route
methods, permissions, and examples, see the [API reference](../reference/api).

## Repository architecture

| Path | Responsibility |
| --- | --- |
| `src/` | React/Vite administration app, pages, components, and API calls. |
| `server/app.ts` | Fastify assembly: HTTP plugins, CORS/Origin, rate limits, errors, health, routes, and frontend mounting. |
| `server/modules/` | Domain routes and logic: auth, content, calendar/rooms, assets, Player, operations/reports, mobile, and compatibility. |
| `server/security/` | Sessions, permissions, CSRF, tokens, encryption, and domain errors. |
| `server/db/` | TypeORM entities, migrations, connection, snapshots, and V1 import. |
| `packages/contracts/` | Zod schemas and types shared between clients and server. |
| `clients/player/` | Standalone V2 web Player, local backend, and Capacitor runners. |
| `clients/flutter-manager/` | Flutter companion application and platform runners. |
| `clients/Manager/` | Admin and Player Electron shells, preload, and packaging configuration. |
| `scripts/` | Startup, imports, maintenance, packaging, and Flutter wrappers. |
| `tests/` | Frontend, API/server, Player, Electron, and localization tests. |
| `docs/` | French and English guides, user manual, architecture, and API reference. |
| `database/`, `storage/` | Historical V1 sources retained for import; not the active V2 database. |

The V2 SQLite database and media are stored under `data/` in development.
Do not delete runtime data to resolve a build problem. Generated files
(`node_modules/`, `dist/`, `.dart_tool/`) are separate from source.

## Requirements and local development

The repository root requires Node.js 22+ and npm 10+. Git is required for
cloning. Flutter builds require Flutter 3.44.8 and the target platform SDKs;
Android requires JDK 17+ and Android SDK 36, while iOS/iPadOS requires
Xcode/CocoaPods.

```bash
npm ci
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run dev
```

The admin and API share `http://127.0.0.1:4173` by default. The first-run
assistant creates the initial administrator after instance setup. Start the
standalone Player separately:

```bash
npm run player:dev
```

The development server serves the app on `PORT` (default 4173) and uses an
additional Vite HMR port. To listen on the local network, use `npm run dev:ip`
after reviewing firewall rules and the intended exposure. Do not expose a
development server to an untrusted network.

### Database and data

`DB_DRIVER` defaults to `sqlite`; PostgreSQL, MySQL, and MariaDB require
`DATABASE_URL`. `DK_DATA_DIR` overrides the data directory (default `./data`
in development and the system user-data directory in production).
`DK_IMPORTS_DIR` overrides the media import location. Explicit migrations run
at startup; `DB_SYNCHRONIZE=true` is rejected in production. Back up the
database and media together before a migration or restore.

Review these production variables in `server/config.ts`:
`NODE_ENV`, `HOST`, `PORT`, `PUBLIC_ORIGIN`, `DB_DRIVER`, `DATABASE_URL`,
`DK_DATA_DIR`, `DK_IMPORTS_DIR`, `SESSION_SECRET`, `BOOTSTRAP_SECRET`,
`TOKEN_PEPPER`, `CSRF_SECRET`, `COOKIE_SECURE`, `TRUSTED_ORIGINS`,
`TRUST_PROXY`, `MAX_UPLOAD_BYTES`, `STORAGE_QUOTA_BYTES`, and
`SESSION_TTL_MINUTES`. Signing/reset keys, OIDC, and managed updates are
optional or conditional; see the [deployment guide](deployment) and
[OIDC configuration](oidc-configuration). Never reuse development secrets in
production.

## Useful commands

| Task | Command |
| --- | --- |
| Development panel and API | `npm run dev` |
| Web build and server TypeScript check | `npm run build` |
| Start Node server with migrations | `npm run start` |
| Vitest unit/integration suite | `npm test` |
| Verify API contracts | `npm run api:verify` |
| List grouped commands | `npm run commands` |
| Check migrations | `npm run commands -- database status` |
| Back up / restore V2 | `npm run commands -- database backup` / `npm run commands -- database restore` |
| Preview V1 import | `npm run commands -- database import-v1 --dry-run` |
| Electron admin | `npm run desktop` |
| Web Player / local Player backend | `npm run player:dev` / `npm run player:backend` |
| Player/Electron Node tests | `npm run test:electron` |
| Flutter analysis/tests | `cd clients/flutter-manager && flutter analyze && flutter test` |
| VitePress documentation | `npm run docs:dev`, `npm run docs:build` |
| Shared TypeDoc API | `npm run docs:api` |
| Validate translations | `npm run i18n:validate` |

The `package:*` scripts build Electron shells for the target platform.
iOS/macOS builds and Windows installers require platform-specific SDKs and
signing setup; see the [installation guide](installation).

## Sessions, permissions, and API conventions

The API uses the HttpOnly `dk_session` cookie for the panel; session mutations
require an `X-CSRF-Token`. Mobile credentials carry limited scopes. The Player
authenticates with `Authorization: Device …`. Permissions belong to members
of each instance and inherit from roles and groups. Do not document a generic
`X-API-Key` header: it is not the active protocol.

Frontend calls must check HTTP status before reading a response and preserve
`requestId` for diagnostics. Never log passwords, cookies, CSRF tokens, PINs,
nonces, pairing proofs, mobile tokens, or Device tokens. Media must be
uploaded to `/api/assets` as multipart data in the `files` field; the server
performs actual type detection and enforces size and quota limits.

## Change workflow

1. Confirm the contract in `packages/contracts/` and the server handler.
2. Update the relevant frontend/client calls and manual guides when user
   behavior changes.
3. Add or adapt tests under `tests/`; API tests should cover permissions,
   CSRF, validation, and error responses.
4. Run targeted tests, then `npm run build` for TypeScript changes; run
   `npm run docs:build` for documentation changes.
5. For migrations, test against a copy of the data and prepare a backup and
   restore plan before operating on a live installation.

The Spec Kit workflow is available under `.specify/` and
`.github/skills/speckit-*`. It organizes new feature planning, but a planned
or unchecked task must not be presented as shipped.

## Developer troubleshooting

| Symptom | Check |
| --- | --- |
| `npm ci` fails | Check Node 22+, npm 10+, the lockfile, and registry access; do not mix `npm install` and `npm ci` without a reason. |
| Port already in use | Set `PORT` to a free port; make sure the Player and server are not competing for one. |
| `DATABASE_URL` configuration error | Non-SQLite databases require a valid `DB_DRIVER` and reachable URL. |
| Production requires a session/secret value | Supply random secrets of at least 32 characters; never enable development values in production. |
| Login works but a mutation returns 403 | Obtain a current CSRF token from `/api/auth/csrf` or login; send `X-CSRF-Token` and check Origin and active permissions. |
| Upload rejected or quota reached | Check detected MIME type, instance limits, disk space, and `/api/storage/policy`. |
| Player cannot enroll | Check server URL/time, ticket generation and expiry; an admin must approve the PIN in Screens. |
| Documentation build fails | Run `npm run docs:build`; fix broken VitePress links and code fences. |

See the [operations troubleshooting guide](troubleshooting) for full
operator-facing recovery steps.
