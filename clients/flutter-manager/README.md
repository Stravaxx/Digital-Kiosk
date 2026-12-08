# Digital Kiosk Manager (Flutter)

Native Material 3 companion for Android, iOS/iPadOS, macOS, Windows and Linux.
The phone shell uses bottom navigation; wider windows switch to a navigation
rail. The interface follows the system light/dark appearance.

## Run

```sh
cd clients/flutter-manager
flutter pub get
flutter run -d <device>
```

On Windows, when the project is on `D:` and the Pub cache is on `C:`, Android
Studio may fail while creating plugin symlinks (`ERROR_INVALID_FUNCTION`). Run
the supplied workaround from the Flutter project directory:

```bat
run-windows-workaround.cmd
```

From the repository root, use
`npm run commands -- flutter run windows-workaround`.

The native calendar provides day, week and month views, an event list, and
event creation, editing and deletion. It uses the instance’s existing rooms
and meeting API, including daily, weekly, monthly and yearly recurrence.
Players can be added from the Displays page using its scanner or PIN pairing
flow.

## Secure connection

1. Save the instance URL and request mobile access.
2. Sign in to the instance as an administrator in the system browser and
   review the requested content/Player permissions and approve the named
   device.
3. The companion polls the V2 approval state and exchanges the one-time
   approval response for a scoped mobile credential.

After approval, the companion can review the fleet and pending Player pairing
requests, see alerts, and manage scheduled events. The calendar accesses rooms
and meetings using the corresponding mobile API permissions. The settings page
also offers persistent accent colors and application information. System and
security settings and user management are not included in the mobile
credential.

Credentials and in-progress poll secrets use `flutter_secure_storage` (Android
Keystore, Apple Keychain, Windows credential protection, Linux Secret Service).
Only the instance URL and non-secret device identifier use application
preferences. Passwords are never requested or retained. HTTPS is recommended
and used when the URL has no explicit scheme. HTTP is also supported for
instances that need it, but it does not encrypt credentials or other traffic;
use it only on a trusted network. Certificate validation is not disabled for
HTTPS connections.

Authenticated API calls send the scoped bearer credential only in the
Authorization header; it is never put in a URL or browser storage. Logging out
revokes the mobile credential server-side and removes its local copy. If the
instance is unreachable, local credentials are still removed and the app
reports that server-side revocation could not be confirmed.

## Platform plugin integration

- `mobile_scanner`: Android camera permission and iOS camera usage description
  are declared in their native manifests.
- `flutter_secure_storage`: platform secure credential stores; Linux packaging
  requires `libsecret-1-dev` and `libjsoncpp-dev` at build time and Secret
  Service support at runtime. Both macOS runner entitlement files declare
  Keychain Sharing; macOS builds must be signed with a development identity
  authorized for the app's Keychain access group. Ad-hoc signing cannot grant
  that entitlement. The macOS runner also enables outbound networking.
- `app_links`: `digital-kiosk://pair` deep links remain registered on Android
  and iOS.
- `Favicon.svg` is the exact V2 Digital Kiosk favicon used in the Flutter
  header. Its rasterized `branding/app-icon.png` source generates platform
  launcher icons using `flutter_launcher_icons.yaml`.

## Validate

```sh
dart format lib test
flutter analyze
flutter test
```

The REST client expects the V2 routes documented in `docs/reference/api.md`.
Players can be found by scanning a pairing QR or entering its eight-digit PIN;
the instance verifies the PIN before returning the pending ticket. Approval
does not impersonate a Player or bypass its device-signature proof.
