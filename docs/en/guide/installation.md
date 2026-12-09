# Installation

This guide covers the current Admin/API, standalone Player, desktop shells,
Flutter companion, and production configuration.

## Requirements

* Node.js 22+ and npm 10+ for the server, admin web app, and JavaScript tools.
* Git to clone the repository.
* Flutter 3.44.8 for Flutter development and builds.
* Android builds: JDK 21 and Android SDK platform/build-tools 36 or newer.
* iOS/iPadOS builds: macOS, Xcode, and CocoaPods.

Client dependencies are independent; install only the toolchains needed for
the application you are developing.

## Install and start the Admin/API

From the repository root:

```bash
npm ci
npm run dev
```

The admin app and API share `http://127.0.0.1:4173` by default; set `PORT` to
choose another port. On first launch, the setup wizard requests the instance
name, language, time zone, and first administrator account. Admin pages require
a valid session.

The V2 SQLite database and media are stored under `./data/` in development.
This is persistent application data, not a disposable build directory. Set
`DK_DATA_DIR` to change the data root and `DK_IMPORTS_DIR` to change the media
directory. Production SQLite data lives under the operating-system user-data
directory. PostgreSQL, MySQL, and MariaDB require both `DB_DRIVER` and
`DATABASE_URL`. Explicit migrations run at startup; backup and migration
procedures are covered in the [deployment guide](deployment).

## Standalone Player

Install the Player's independent dependencies and start it in a second
terminal:

```bash
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run player:dev
```

The development Player normally listens at `http://127.0.0.1:5174` and uses
the local API. It is separate from the administration app. To run its Electron
shell, use `npm run desktop:player`; to run the local Player backend, use
`npm run player:backend`.

## Desktop shells

```bash
npm run desktop          # Electron Admin
npm run desktop:player   # Electron Player
```

Build installable packages on the target platform:

```bash
npm run package:admin:win
npm run package:admin:mac
npm run package:admin:linux
npm run package:player:win
npm run package:player:mac
npm run package:player:linux
npm run package:player:linux:arm64
```

Packages are written under `release/admin/` and `release/player/`. Project
macOS packages use ad-hoc signing and do not require an Apple account or
certificate, but they are not notarized and do not meet official Apple
distribution requirements. Gatekeeper may require explicit user approval on
first launch. A CI-produced artifact has not necessarily been run on a
physical device.

The packaged **DK Server** listens on private network interfaces. From another
device on the LAN, open `http://<PC-IP>:4173`. On Windows, allow DK Server
through Windows Defender Firewall for the **Private network** profile if
connections are blocked. To restrict it to local access, set
`DK_SERVER_HOST=127.0.0.1` before launching the app.

The `package:player:linux:arm64` command builds only an ARM64 `.deb`, intended
for 64-bit Raspberry Pi OS (Bookworm) and compatible Debian systems. Verify
`dpkg --print-architecture` reports `arm64`, then install it with
`sudo apt install ./DK-Player-*-arm64.deb` from the directory containing the
package. The package does not enable
automatic login or start the Player at boot. CI verifies the package
architecture and launches the installed app under a virtual X server; this
does not replace testing HDMI, GPU, video codecs, and performance on a real Pi.

### Debian Player without a desktop environment

The `.deb` package provides `dk-player-kiosk`. On a console-only Debian
installation with a connected display, run it from a regular user's local TTY:

```bash
dk-player-kiosk
```

It launches the DK Player Electron app fullscreen. If no graphical session is
already active, it starts a minimal Xorg session with `xinit`; no desktop
environment, Cage, or separately installed Chromium is required. `xserver-xorg`,
`xinit`, and `x11-xserver-utils` are installed as Debian package dependencies.
The launcher disables the screen saver and DPMS while running to prevent the
display from turning off.

Run this command from the machine's local console, not over SSH or as a
background service without a user/TTY session. A connected display, working
graphics driver, and user access to the TTY/GPU are still required; a CLI-only
installation cannot display the interface without a graphics server.

## Flutter companion

Run development checks from `clients/flutter-manager/`:

```bash
flutter pub get
flutter analyze
flutter test
```

Grouped Flutter commands are listed in the JSON catalog using `npm run
commands`:

```bash
npm run commands -- flutter devices
npm run commands -- flutter build android apk
npm run commands -- flutter build android appbundle
npm run commands -- flutter build ios simulator
npm run commands -- flutter build ios device
npm run commands -- flutter build ios ipa
npm run commands -- flutter build linux
npm run commands -- flutter build macos
npm run commands -- flutter build windows-workaround
```

Configure Flutter to use JDK 21 with `flutter config
--jdk-dir="<path-to-jdk-21>"`. Otherwise, Flutter may select Android Studio's
bundled JDK 25, which is incompatible with the project's current Kotlin
version.

The Windows workaround runs from PowerShell and can use a local NTFS mirror
when plugin symlinks fail across filesystems. The CI job runs analysis, tests,
and `flutter build windows --release`. This does not verify Android, Apple,
Linux, or macOS outputs; build and validate the target you intend to use.
Unsigned validation builds are not store-ready. Android distribution needs
release signing, and Apple distribution needs signing credentials and the
appropriate provisioning setup. For the app workflow, permissions, and
platform-specific caveats, see the [Flutter manager guide](mobile-app).

## Production configuration

Run `npm run build`, then `npm run start`. Configure `NODE_ENV=production`,
`PUBLIC_ORIGIN`, persistent storage, HTTPS, and independent random secrets of
at least 32 characters: `SESSION_SECRET`, `TOKEN_PEPPER`, `CSRF_SECRET`, and
`BOOTSTRAP_SECRET` when used. Configure `COOKIE_SECURE` behind HTTPS and set
`TRUST_PROXY` only behind a trusted proxy. In production,
`DB_SYNCHRONIZE=true` is rejected.

HTTP remains supported on private networks: the application does not add HSTS
or the CSP directive that upgrades HTTP resources to HTTPS. Set `PUBLIC_ORIGIN`
to the scheme, host, and port clients actually use. A reverse proxy must not
add HSTS if that same origin also needs to remain available over HTTP. Safari
may retain an older HSTS rule for a host; clear that site's data in Safari or
test with an IP address/hostname that has not previously been visited over
HTTPS. Production OIDC still requires HTTPS.

OIDC is disabled by default. Configuration requires `OIDC_ISSUER`,
`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`,
`OIDC_ROLE_CLAIM`, and `OIDC_ROLE_MAP`; see the
[OIDC configuration guide](oidc-configuration). A managed update requires an
HTTPS manifest URL and its matching public key, and execution is disabled by
default. The [deployment guide](deployment) covers server settings and
backups.

## Documentation development

```bash
npm run docs:dev
npm run docs:build
npm run docs:api
```

`docs:dev` starts VitePress locally. `docs:build` generates the documentation
site and TypeDoc output; `docs:api` generates TypeDoc only.

## Common issues

* **Unsupported Node version or syntax error:** check `node --version` (22+)
  and `npm --version` (10+), then reinstall with `npm ci`.
* **Port is already in use:** choose a different `PORT`. The Player and API use
  separate ports; expose services only to the intended networks.
* **`DATABASE_URL` is missing:** it is required for every `DB_DRIVER` other
  than SQLite.
* **Production secret is required:** supply the required random values;
  development defaults are for local use only.
* **No session after bootstrap/login:** keep the session cookie and request
  `/api/auth/csrf` to obtain a token before a mutation.
* **Upload fails:** check quota, `MAX_UPLOAD_BYTES`, actual file type, and
  write permissions on `DK_IMPORTS_DIR`.

For an existing deployment, back up the database and media before a restore
or migration. See [troubleshooting](troubleshooting) and
[operations](operations).
