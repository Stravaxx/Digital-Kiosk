# Overview

Digital Kiosk is a digital-signage platform for managing screens, playback content, and day-to-day operations.

## Current architecture (2.x)

- **Administration panel:** React 19 + Vite, in `src/`.
- **API/backend:** Fastify 5, with TypeORM-managed persistence in `server/`.
- **Player:** a separate React application in `clients/player/`; it is not served as a route inside the admin panel.
- **Flutter companion client:** multi-platform companion app in `clients/flutter-manager/`; available features vary by target and its platform toolchain.

**Electron shells** in `clients/Manager/` wrap the Admin and standalone Player for desktop. The active web backend is Fastify; the earlier Express service is not the current API.

## Typical workflow

1. Start the V2 API and administration panel with `npm run dev`.
2. Set up the site and rooms, then upload media and create/publish playlists.
3. Start the standalone Player with `npm run player:dev`.
4. The Player creates a device identity and requests a pairing PIN. An administrator reviews and approves the pending request in the Screens area.
5. After pairing, the Player authenticates with its device token, receives its assigned layout and context, and sends heartbeats.
6. Monitor the screen and manage its content from the administration panel.

For exact setup steps, see [Installation](/en/guide/installation). For endpoint methods, permission requirements, and request/response examples, see the [full English API reference](/en/reference/api).

## Player capabilities and boundaries

The standalone Player renders supported layout widgets and can cache its last valid snapshot and authorized media for offline playback. Layout editing is not available in the administration panel. Do not assume it has every offline capability of the older V1 player.

## Documentation language

The French documentation remains a source of truth for implementation details.
English equivalents are provided under `docs/en/` for setup, operation,
manual pages, and the complete V2 API.
