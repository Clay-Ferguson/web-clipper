#!/usr/bin/env bash
# Checks and builds the extension into .output/chrome-mv3.
#
#   ./build.sh

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

if [[ ! -d node_modules ]]; then
  echo "Installing dependencies..."
  npm ci
fi

# `set -e` stops the build if either of these fails.
npm run typecheck
npm test

npm run build

out=".output/chrome-mv3"
if [[ ! -f "$out/manifest.json" ]]; then
  echo "Error: expected $out/manifest.json, but it wasn't created." >&2
  exit 1
fi

echo
echo "Built $PWD/$out"
echo
echo "In chrome://extensions, click the reload arrow on the Web Clipper card."
echo "The first time, turn on Developer mode, click Load unpacked, and choose that folder."
