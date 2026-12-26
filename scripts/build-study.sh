#!/bin/sh
set -eu
export PATH="$HOME/.vite-plus/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$SRCROOT/renderer"
if [ ! -x node_modules/.bin/esbuild ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
    npm ci --ignore-scripts --include=dev --no-audit --no-fund
fi
mkdir -p "$(dirname "$SCRIPT_OUTPUT_FILE_0")"
node build.mjs "$SCRIPT_OUTPUT_FILE_0"
