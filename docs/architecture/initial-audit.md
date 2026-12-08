# Initial CMS and Player audit

## Scope and evidence

This initial inventory was prepared from the repository's package manifest,
source modules, contracts, database entities and migrations, and existing test
suites. It describes code found in the repository; it is not a claim that every
listed workflow has been exercised on every supported operating system.

## Applications and runtime

| Area | Existing implementation |
| --- | --- |
| Admin CMS | React 19 and TypeScript, built with Vite. `src/App.tsx` owns the main administration shell; `src/components/CanvasEditor.tsx` implements the visual layout editor. |
| API server | Node.js, TypeScript and Fastify 5. Feature routes are grouped under `server/modules/`; authentication, permissions, and audit support are in `server/security/`. |
| Persistence | TypeORM entities in `server/db/entities.ts`; SQLite and PostgreSQL are configured by `server/db/data-source.ts`. Database changes are handled by timestamped migrations. |
| Shared contracts | Zod schemas and Player protocol definitions are in `packages/contracts/`. The layout contract currently supports schema version 1 and validates widget bounds and widget counts. |
| Player clients | A React Player runtime exists under `clients/player/`, with a separate layout renderer and Player backend. Electron and Capacitor packaging are represented by root scripts and the `clients/Manager/` and Player package configuration. A Flutter manager is also present and driven through `scripts/flutter-manager.cjs`. |
| Validation | Vitest suites cover API behavior, database migrations, widget contracts and Player rendering. The package scripts also provide type checking, production builds, locale validation, and documentation builds. |

## Existing CMS and Player capabilities

- Layouts, templates, playlists, rooms, screens, groups, and assets use existing
  resource APIs and instance-scoped persistence.
- The visual editor supports seven widget types: clock, date, text, calendar,
  media, weather, and logo/banner. Date rendering supports locale, timezone,
  and configurable format. The editor supports percentage-based placement, drag,
  resize, keyboard movement, layer ordering, orientation-specific layouts,
  templates, preview, draft saving, debounced undo/redo history, per-widget
  locking, and temporary hiding.
- The Player renderer consumes layout widgets and has accessibility-related
  rendering support, including reduced motion and low-vision styling.
- The month calendar already lays multi-day events across their occupied days
  using grid-spanning segments; helper tests cover multi-day duration and
  daylight-saving boundaries.
- Settings are grouped into general, broadcast, storage, access and security,
  alerts, reports, and updates sections. OIDC, user/group administration, and
  configurable roles are part of the access/security section.
- Player enrollment uses pairing tickets, a device proof, and device tokens.
  Player bootstrap and context APIs are separate from the Admin APIs.
- Existing API authorization is permission-based, and resource operations are
  scoped to the active instance. Relevant mutations are audited.
- English and French static catalogs and locale validation are in place.

## Gaps identified against the CMS/Player brief

- Before this change, layout writes and Player reads shared the same `data`
  field. A draft save could therefore replace the configuration currently
  delivered to a Player. The editor had a save action but no separate,
  versioned publish operation.
- The editor is a useful existing composition surface, but the current widget
  catalog and layout contract do not cover the full requested catalogue,
  responsive flow-container model, scene scheduling, or conflict-recovery
  workflow.
- The repository contains existing screens, resources, and publication-related
  operations, but this inventory does not establish a complete project/version
  lifecycle or prove every dashboard state is backed by live fleet data.
- Offline playback and native packaging capabilities vary by client. They
  require targeted device and platform verification beyond the server tests.
- The requested Figma screens could not be inspected because the connected
  Figma account does not have access to the source file. See
  [figma-audit.md](../design/figma-audit.md).

## Implemented in this change

Layout records now retain a published snapshot, name, version, and timestamp
separately from editable draft data. Publishing is permission-protected,
validated, instance-scoped, and audited. The Player bootstrap and context APIs
read the published snapshot; historical layouts marked `active` remain
available until they are first edited, at which point their active data is
preserved as the published snapshot. Subsequent draft edits do not replace that
snapshot.

The Admin editor also exposes publish, undo/redo, and per-widget show/hide and
lock controls. Player rendering and context APIs omit hidden widgets while the
editor retains a dimmed representation for editing. The editor also
distinguishes unsaved changes from saved-but-unpublished draft changes. The
broadcast settings tab is labeled without the redundant “Player” qualifier.
An additive database migration and focused API, Player-flow, calendar, and
migration tests cover these changes.

This does not complete the larger CMS/Player feature brief or assert that its
remaining gaps are implemented.

## Follow-up audit — 2026-10-26

The `/layouts` route now mounts the existing `CanvasEditor` and checks
`layouts:write`; the former unavailable-state notice is obsolete. On viewports
at or below 720 CSS pixels, the editor previously hid all controls. It now
exposes separate Widgets, Screen, and Properties panels, with tap selection,
widget actions, a long-press context menu, and a constrained preview canvas.
The context menu now supports duplicate/copy/cut/paste, lock/show/hide,
freeform layer ordering, rename, and confirmed deletion. Keyboard equivalents
are scoped to the editor and text-entry fields are excluded.

This follow-up was performed with 405 existing staged, unstaged, deleted,
renamed, and untracked worktree entries at inspection time. The changes were
left intact; no broad cleanup, reset, or staging operation was performed.

The editor remains a seven-widget composition tool, not the complete guided
builder, responsive widget registry, or project/scene management product
described in the wider CMS brief. The additional gaps and test evidence are
recorded in the [CMS V2 audit report](./cms-v2-audit-report.md).
