#!/bin/sh
set -eu

cat > /usr/bin/dk-player-kiosk <<'PLAYER_LAUNCHER'
#!/bin/sh
set -eu

player="/opt/DK Player/dk-player"
if [ ! -x "$player" ]; then
  echo "DK Player executable not found at $player." >&2
  exit 127
fi

if [ "$(id -u)" -eq 0 ]; then
  echo "Do not run DK Player as root; launch it from a regular user's local session." >&2
  exit 1
fi

export DIGITAL_KIOSK_PLAYER_KIOSK=1
if [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
  if [ -n "${DISPLAY:-}" ]; then
    xset s off
    xset s noblank
    xset -dpms
  fi
  exec "$player" "$@"
fi

if ! command -v xinit >/dev/null 2>&1; then
  echo "xinit is required to start DK Player from a text console." >&2
  exit 127
fi
if ! tty -s; then
  echo "Start DK Player from a local TTY session, not over SSH or as a background service." >&2
  exit 2
fi
if [ -n "${SSH_TTY:-}${SSH_CONNECTION:-}" ]; then
  echo "Start DK Player from the machine's local console, not over SSH." >&2
  exit 2
fi

console_tty=$(tty)
case "$console_tty" in
  /dev/tty[0-9]*)
    virtual_terminal=${console_tty#/dev/tty}
    ;;
  *)
    echo "DK Player needs to start from a local Linux virtual terminal." >&2
    exit 2
    ;;
esac

exec xinit /bin/sh -c 'set -eu; xset s off; xset s noblank; xset -dpms; exec "$@"' dk-player-kiosk "$player" "$@" -- :0 "vt$virtual_terminal" -keeptty -nolisten tcp
PLAYER_LAUNCHER

chmod 0755 /usr/bin/dk-player-kiosk
