#!/bin/sh
set -eu

case "${1:-}" in
  remove|purge)
    rm -f /usr/bin/dk-player-kiosk
    ;;
esac
