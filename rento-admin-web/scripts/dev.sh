#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."

# IntelliJ opened from the macOS Dock may inherit a minimal PATH.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null || [[ ! -x node_modules/.bin/vite ]]; then
  echo "Install Node.js 24 and run npm ci in rento-admin-web before launching." >&2
  exit 1
fi

exec ./node_modules/.bin/vite --open
