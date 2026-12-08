# Player runtimes

The active standalone Player is React. Supported delivery forms depend on the
platform:

- browser/development;
- Electron desktop shell;
- Capacitor mobile runtime;
- separate loopback control backend.

The local browser display is read-only and separate from the control backend.
It never receives the raw Device token. Pairing, authorization, heartbeat,
diagnostics, renewal, and token rotation remain server-mediated.

For Web development, start `npm run dev` and then `npm run player:dev`. Vite
listens on port `8443` by default; another device on the LAN can open the IPv4
address printed by Vite. The development Player is registered with the
`web` platform. Its control backend remains bound to loopback, while private
or shared IPv4 LAN/VPN browser origins are allowed. Browsers using the same
local backend share one Player identity and do not create independent paired
screens. The read-only network display remains available on port `4176` by
default (T052).

Verify an actual platform package before claiming platform parity.
