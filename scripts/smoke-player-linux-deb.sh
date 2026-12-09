#!/usr/bin/env bash
set -euo pipefail

deb_path="$(realpath "${1:?Usage: smoke-player-linux-deb.sh <package.deb>}")"
package_arch="$(dpkg-deb --field "$deb_path" Architecture)"
package_name="$(dpkg-deb --field "$deb_path" Package)"
if [[ "$package_arch" != "arm64" ]]; then
  echo "::error::Expected an arm64 package, found '$package_arch'."
  exit 1
fi

sudo apt-get install -y xvfb
sudo apt install -y "$deb_path"
player_binary="$(dpkg-query --listfiles "$package_name" | awk '$0 ~ /\/dk-player$/ { print; exit }')"
if [[ -z "$player_binary" || ! -x "$player_binary" ]]; then
  echo "::error::Packaged dk-player executable not found for '$package_name'."
  dpkg-query --listfiles "$package_name"
  exit 1
fi

PLAYER_BINARY="$player_binary" xvfb-run -a bash -euo pipefail <<'SMOKE'
log_file="$RUNNER_TEMP/player-arm64-smoke.log"
targets_file="$RUNNER_TEMP/player-arm64-targets.json"
port=9227
"$PLAYER_BINARY" --no-sandbox --disable-gpu --remote-debugging-port="$port" >"$log_file" 2>&1 &
app_pid=$!
trap 'kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true' EXIT

for attempt in $(seq 1 45); do
  if curl --silent --fail "http://127.0.0.1:$port/json/list" -o "$targets_file" \
    && node -e '
      const fs = require("node:fs");
      const targets = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      process.exit(targets.some((target) => target.type === "page" && target.webSocketDebuggerUrl) ? 0 : 1);
    ' "$targets_file"; then
    echo "Packaged Player renderer is available through Chromium DevTools."
    exit 0
  fi

  if ! kill -0 "$app_pid" 2>/dev/null; then
    cat "$log_file"
    echo "::error::Packaged Player exited before its renderer became available."
    exit 1
  fi
  sleep 1
done

cat "$log_file"
echo "::error::Timed out waiting for the packaged Player renderer."
exit 1
SMOKE
