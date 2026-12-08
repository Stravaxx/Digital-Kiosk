# Player

The Player is a separate React application delivered through browser, Electron,
or Capacitor runtimes. It authenticates with a persistent key and Device token.

Pair through Screens, verify the screen and network, then monitor heartbeats.
Renew or rotate credentials as directed; a `401` or server revocation requires
re-enrollment. The read-only display endpoint is separate from the Player
control backend and never exposes the Device token.

Layout editing does not make the Player layout editor available in the admin
panel.
