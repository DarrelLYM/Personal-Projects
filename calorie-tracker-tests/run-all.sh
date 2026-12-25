#!/usr/bin/env bash
# Runs every browser test suite for the calorie tracker against a local copy of the app and a fake Firebase (mock/).
# Nothing touches the real Firebase project. Needs Node with Playwright + Chromium, and Python 3.
# Usage: bash calorie-tracker-tests/run-all.sh [work-dir]     Results: <work-dir>/r-<suite>.txt
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
APP="$HERE/../calorie-tracker"
W=${1:-$(mktemp -d)}; mkdir -p "$W"
cp -r "$HERE/mock" "$W/"; cp "$HERE"/suites/*.js "$W/"
(cd "$APP" && exec python3 -m http.server 8767 >/dev/null 2>&1) & SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 1
for s in full full2 account-isolation account-isolation-b tour tour-stress attack-app username-repair extras zichar careless fuzz fuzz2 layout; do
  echo "== $s"
  (cd "$W" && timeout 900 node "$W/$s.js" "$W" > "$W/r-$s.txt" 2>&1) || echo "   (exited with an error)"
  grep -E "^FAIL|passed, .* failed|errors: [1-9]|overflow|script errors" "$W/r-$s.txt" | head -20
done
echo "== reminder rules"
(cd "$APP/scripts/notify" && { [ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null; } && node --test reminders.test.mjs 2>&1 | grep -E "^# (pass|fail)")
echo "Full output in $W"
