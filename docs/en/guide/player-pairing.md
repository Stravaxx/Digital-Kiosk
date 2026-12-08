# Player pairing

The V2 Player is a standalone client in `clients/player/`, separate from the admin panel and API. Start the admin/API with `npm run dev` and the Player with `npm run player:dev`.

## Device identity and tokens

The Player creates a device ID and an RSA key pair. Its private key signs the pairing claim and never leaves the client. The web client stores its device token in origin-local storage. **Legacy desktop packaging note:** the optional Electron shell encrypts the token with operating-system secure storage before writing it to application data; pairing is blocked if secure storage is unavailable. That shell and its packaged loopback runtime (`http://127.0.0.1:4175`) are not the current browser-based admin/Player architecture.

Player runtime requests use `Authorization: Device <device-token>`, not the administrator's session.

## Unattended server discovery

The Player discovers central servers on the local network with DNS-SD/mDNS (`_digital-kiosk._tcp`). It retries without asking for a URL when no server is available. When multiple instances are visible, it does not select one arbitrarily: pairing requests are sent to every reachable server and each ticket is polled. In `player:dev`, the configured local server is added to the targets as well. Pairing completes with the first server that approves the device. Approve the device on only one server to avoid creating duplicate screens. If every request is rejected, **Retry** creates fresh tickets. New-device approval remains exclusively in the administration experience.

Native discovery is implemented for Android and iOS. The DNS-SD record advertises the actual HTTP listener port and, when `PUBLIC_ORIGIN` is a usable canonical HTTPS origin, publishes that origin separately. Android retains the HTTPS-only transport requirement and uses that HTTPS origin with a trusted certificate; without one it remains unconfigured. It does not attempt TLS against the `.local` service hostname. iOS can use the local HTTP service and requires Apple's local-network permission on first access.

## Pairing flow

1. The Player calls `POST /api/player/pair/init` with its device identity, public key, name, and platform. It displays the returned eight-digit PIN.
2. An authenticated administrator opens **Screens → Pair a Player**. The admin panel polls `GET /api/player/pair/requests` for pending requests.
3. After checking the device name and platform against the physical device, the administrator approves the ticket and may assign a room and layout.
4. The Player checks the ticket with `GET /api/player/pair/status`, signs `ticketId.nonce.deviceId`, then claims a device token with `POST /api/player/pair/claim`.
5. It uses the device token for authorization, bootstrap, context, heartbeat, and command acknowledgement requests.

Approval and pending-request routes require an authenticated administrator with screen-write permission. Pair initialization and claim are rate-limited. The PIN and nonce are stored as hashes; claim requires a signature from the key registered at initialization. Requests expire after five minutes, and invalid claims are limited. Use HTTPS for servers reachable over untrusted networks.

Safari can also display the offline pairing QR on an HTTP origin within a local network. This does not change the HTTPS requirement for production OIDC; use HTTPS outside a trusted network.

## Playback and current limits

The Player renders clock, text, calendar, and media widgets. A media zone can play a playlist of local media in configured order and duration, then loop. Protected media is fetched only after Player authorization and validation that the asset is referenced by the assigned layout or playlist.

The last valid snapshot and authorized media are cached locally for seven days. Playback may resume from cache after an offline restart and synchronization resumes when connectivity returns. Heartbeats update status and deliver server commands.

Weather uses Open-Meteo with a configured city or device geolocation after browser permission; location is transmitted to the external service. Failed playlist items are skipped, and the zone reports an error if none can be loaded. External media-source validation and persistent error logs are not implemented. Exhaustive offline recovery and native Windows/macOS/Linux packaging still need validation, and administrators cannot configure retention yet. The current Player does not claim all offline capabilities of the old V1 client.

See the [API reference](/en/reference/api) for the current Player endpoint contracts.
