#!/usr/bin/env bash
# Simulated outsider attacks against calorie-tracker/firestore.rules on a local Firestore emulator (never the real project).
# Needs Java (for the emulator). Usage: bash calorie-tracker-tests/run-rules.sh [work-dir]
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
W=${1:-$(mktemp -d)}; mkdir -p "$W"
cp "$HERE"/rules/* "$W/"; cp "$HERE/../calorie-tracker/firestore.rules" "$W/"
cd "$W"; [ -d node_modules ] || npm install --no-audit --no-fund >/dev/null
npx firebase emulators:exec --only firestore --project demo-attack "node attack.mjs" 2>&1 | grep -E "^(BLOCKED|ALLOWED|INTACT|CHANGED)"
