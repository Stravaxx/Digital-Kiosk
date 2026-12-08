# Flutter companion manager

The manager is Digital Kiosk's Flutter Material 3 companion client. It
connects to a V2 instance to enroll Players, review screens and alerts, and
manage room events without opening an embedded CMS page.

## Install and run

Requirements: a Flutter/Dart version compatible with
`clients/flutter-manager/pubspec.yaml`. From the repository:

```bash
cd clients/flutter-manager
flutter pub get
flutter analyze
flutter test
flutter run
```

The project has Android, iOS/iPadOS, macOS, Windows, and Linux targets.
Platform builds require their corresponding toolchains (Android SDK and JDK,
or Xcode and CocoaPods for Apple targets). Root-level build commands and
platform prerequisites are in the [installation guide](./installation.md).

The Windows CI job installs dependencies and runs analysis, tests, and a
Windows release build. Do not infer that a different target was built or
validated from this CI result: run the target-specific build and, where
needed, physical-device checks before claiming support or publishing an
artifact. The repository does not currently provide a Flutter web target.
Windows Flutter builds with plugins may require the NTFS workaround described
by `scripts/flutter-windows-workaround.ps1`.

On the connection screen, enter the instance's full URL using `https://` or
`http://`. Android requires HTTPS and blocks cleartext traffic natively. On
macOS, Windows, and Linux, HTTP remains limited to local or private addresses;
public servers require HTTPS. The app asks for explicit confirmation before
the first HTTP exchange for each profile. Consent does not encrypt traffic.
Changing a server URL clears credentials and enrollment requests associated
with the old address. First connection and every mobile-session renewal require
approval from a signed-in user on the instance.

## Navigation and features

### Screens

The **Screens** tab lists enrolled Players and pending enrollment requests.
Screens, alerts, dashboard Player counts, and upcoming events refresh
automatically every minute while their tab is open.

When there are no screens, the app displays **“No screen has been added to
your instance. Add one?”** and an **Add screen** button. On Android and
iOS/iPadOS, the button opens the QR scanner; on other platforms it focuses
the PIN field. Pairing requires cryptographic proof from the Player and
approval by an instance user; the PIN alone does not grant access.

### Calendar

The **Calendar** tab uses Flutter Material 3 components and the V2 scheduling
API:

* **Day**, **Week**, and **Month** switch the displayed period.
* Arrows and the date picker navigate between periods.
* Month view always displays a six-week grid, including adjacent-month dates,
  and marks events that span multiple days. The calendar refreshes once per
  minute and supports chronological, A–Z, and Z–A sorting.
* **Event** opens the creation form. An event needs a title, room, start, and
  end.
* Event actions can edit or delete a series. Deleting a recurring event
  removes its entire series.
* Recurrence supports daily, weekly, monthly, or yearly intervals, weekday
  selection for weekly events, and an end by occurrence count or date.

Entered local times are converted to UTC instants, and a series stores the
device's local IANA timezone (for example, `Europe/Paris`) so recurring events
stay at local time across daylight-saving changes. Create rooms in the
instance before assigning events to them.

The calendar uses `GET /api/meetings`, `POST /api/meetings`,
`DELETE /api/meetings/:id`, and `GET /api/rooms`. `POST` creates an event when
no ID is supplied and updates the event identified by `id`; updates also send
`expectedVersion`. If the event changed since it was read, the server returns
`409 MEETING_VERSION_CONFLICT` with both versions, and the app asks which one
to keep before another write. Relevant mobile permissions are
`meetings:read`, `meetings:write`, and `rooms:read`. See the
[V2 API reference](../reference/api.md) for request and response schemas.

### Alerts, appearance, and app information

The **Alerts** tab shows instance alerts and distinguishes a network failure
from an empty list. An alert can be deleted after confirmation; mobile
approval requests the `alerts:write` permission. Dismissed generated alerts
do not reappear while their source condition persists.

In **Settings**, users can choose the language, light/dark mode, and an
accent color (blue, red, green, orange, gray, or purple). Appearance
preferences are stored locally and persist on the device. Fields and
selectors use the same Material 3 theme as the buttons.

**App information** shows the icon, name, description, GitHub repository,
version, build number, and direct dependencies.

## Storage and security

Server URLs, appearance preferences, and non-sensitive profile metadata are
stored in `SharedPreferences`. Mobile access credentials are kept in the
platform secure storage, not ordinary preferences. Signing out attempts to
revoke the credential at the server and removes it from local secure storage.

Authenticated requests use the mobile credential and permissions granted by
the instance. Mutations go through the V2 routes and authorization checks; do
not expose an unencrypted HTTP server on a public network.

## Architecture

* Flutter application: `clients/flutter-manager/lib/`.
* Interface and navigation: `src/companion_app.dart`.
* Native calendar: `src/native_calendar.dart`.
* Connection, secure renewal, and API calls: `src/mobile_session.dart`.
* Accounts and multi-server profiles: `src/mobile_accounts.dart`.
* French and English copy: `src/mobile_localization.dart`.
* The shared API is defined by server routes and `packages/contracts/`;
  mobile calendar events are not stored in a second database.

## Common issues

| Symptom | Check |
| --- | --- |
| Server not found or unreachable | Check the `http`/`https` scheme, host, port, network, and `/api/health`. |
| Request is pending | An authorized user must approve enrollment on the instance. Refuse it or restart pairing if the request expired. |
| Mobile access expired or revoked | Reconnect the profile; the instance must approve the client again. |
| No events appear | Check the date range, timezone, `meetings:read`, and active instance. |
| Create/update is refused | Check `meetings:write`, room existence, and that the end time follows the start. |
| Alert deletion is refused | Check mobile `alerts:write`; if the old credential lacks it, enroll again and approve the permission. |
| Room is unavailable in the form | Check `rooms:read`, network access, and that the instance has at least one room. |
| Recurring event shifts time | Check the device's local timezone and the event's saved timezone. Existing series retain their original timezone when edited. |
| QR scan is unavailable | Grant camera access; otherwise enter the Player's temporary PIN in Screens. |

Server errors appear in the app; retry after resolving authorization or
connectivity. A room-loading error does not prevent event browsing and
provides a retry action.

## Local validation

```bash
cd clients/flutter-manager
flutter analyze
flutter test
flutter build windows --release
```

CI runs the Windows release build above. Android and Apple build commands,
SDK requirements, signing status, and device-validation caveats are covered in
the [installation guide](./installation.md) and must be checked for the target
you intend to distribute.
