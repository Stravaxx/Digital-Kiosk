# Product overview

Digital Kiosk helps teams publish and operate information screens from a web administration panel, with a separate playback client for each screen.

## Main parts

| Part | Purpose |
| --- | --- |
| Administration panel (`src/`) | Manage screens, rooms, media, playlists, layouts, events, settings, and operational status. |
| API/backend (`server/`) | Authenticate administrators and Players, validate requests, persist data, and coordinate playback. It is built on Fastify 5 and TypeORM. |
| Standalone Player (`clients/player/`) | Enroll a device, pair it with an administrator-approved screen, download its assigned content, and report status. |
| Flutter companion (`clients/flutter-manager/`) | Maintained as a separate administration client. Static analysis and tests are automated, while unsigned platform builds and physical-device validation remain target-specific; see the [Flutter guide](/en/guide/mobile-app) for commands and status. |

Electron shells and the previous Express API belong to the legacy V1 runtime and are not required for the current browser-based administration and Player workflow.

## Content workflow

1. Define the rooms used by the site and its events.
2. Upload assets and arrange them into playlists.
3. Use supported playlist and express-message workflows to prepare what is
   currently available. Layout creation and editing are unavailable in the
   current administration panel; see the [user manual](/en/guide/user-manual)
   before treating layout routes as an operator feature.
4. Pair the standalone Player to the screen using the approval flow.
5. Check playback and device health from the admin panel.

The [user manual](/en/guide/user-manual) links to translated guidance for [rooms](/en/guide/manual/rooms), [calendar](/en/guide/manual/calendar), and [layouts](/en/guide/manual/layouts).

## Version and architecture

The active codebase is the V2 application. The admin is React + Vite; its server is Fastify 5 with TypeORM persistence. The Player is a separate React client. Older documentation about Express, V1 API keys, or Electron all-in-one packaging describes legacy functionality unless explicitly identified otherwise.
