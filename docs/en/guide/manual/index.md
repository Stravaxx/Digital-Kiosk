# User-manual page index

This index introduces the main administration areas. All administration pages require a session, and visible navigation entries depend on account permissions. The French [complete page index](/guide/manual/) includes additional guidance.

## Main areas

| Page | Route | Purpose |
| --- | --- | --- |
| Dashboard | `/` | Review overall status, screens, and recent activity. |
| Screens | `/screens` | Pair a Player, check its status, and send commands. |
| Assets | `/media` | Upload and manage files used by playlists. |
| Playlists | `/playlists` | Create and order playback content. |
| [Calendar](/en/guide/manual/calendar) | `/calendar` | Review events and their room assignments. |
| [Rooms](/en/guide/manual/rooms) | `/rooms` | Manage rooms used by screens and calendar events. |
| Room usage | `/room-usage` | Review room occupancy and scheduled durations. |
| [Layouts](/en/guide/manual/layouts) | `/layouts` | Work-in-progress page; Layout creation/editing is unavailable. |
| [Announcements](/en/guide/manual/announcements) | `/announcements` | Schedule and publish messages targeted to screens. |
| Message express | `/content` | Publish text with a media item or playlist. |
| Alerts | `/alerts` | Acknowledge and manage reported incidents. |
| Logs | `/logs` | Search technical and business events. |
| Settings | `/settings/general` | Configure instance, playback, storage, access, and updates. |
| About | `/about` | Review version and project information. |
| Update | `/update` | Review GitHub releases and verification status; automatic installation is unavailable. |

## Direct routes outside navigation

These pages are not listed in the main navigation. Direct access still requires a session and the appropriate account permission.

| Page | Route | Purpose |
| --- | --- | --- |
| [Templates](/en/guide/manual/templates) | `/templates` | Template resources if exposed by the installed implementation. |
| [Storage](/en/guide/manual/storage) | `/storage` | Review disk usage and media data. |
| [Operations](/en/guide/manual/ops) | `/ops` | Review monitoring and availability indicators. |

## Other routes

- `/login` — sign in, or initialize the administrator account when required.
- The standalone Player is a separate application, not an admin-panel route. A new Player enrolls and waits for an administrator-approved pairing.
- Documentation and API references are guides, not pages in the admin-panel navigation.

## First-use workflow

1. Initialize the administrator account and verify access.
2. Add rooms, import media, create playlists, and publish with Message express. Layout editing is currently unavailable.
3. Start the Player, obtain its PIN, and approve its pairing request from Screens.
4. Verify playback and device status; use the operational views available to the account.

## Known limitations

- Layout creation and editing are unavailable from the panel; direct routes show the same work-in-progress state.
- Custom roles, groups, and OIDC are configurable. Automatic update installation and rollback are not available.
- The Flutter client is maintained separately and requires Flutter and platform toolchains for local builds; see the [mobile app guide](/en/guide/mobile-app).
