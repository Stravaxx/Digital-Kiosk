#!/usr/bin/env bash
set -euo pipefail

node_version="$(node -p 'process.versions.node')"
headers_dir="$(mktemp -d)"
archive="$headers_dir/node-headers.tar.gz"

curl --fail --location --silent --show-error --retry 3 \
  "https://nodejs.org/download/release/v${node_version}/node-v${node_version}-headers.tar.gz" \
  --output "$archive"
tar -xzf "$archive" --strip-components=1 -C "$headers_dir"

if [[ ! -f "$headers_dir/include/node/node.h" ]]; then
  echo "Node headers were not found in the downloaded archive." >&2
  exit 1
fi

if command -v cygpath >/dev/null 2>&1; then
  cygpath --windows "$headers_dir"
else
  printf '%s\n' "$headers_dir"
fi
