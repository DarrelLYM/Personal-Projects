# Calorie tracker tests

Checks for `calorie-tracker/`, run locally. Nothing here touches the real Firebase project or anyone's data.

- `bash calorie-tracker-tests/run-all.sh`: every browser suite in `suites/` (Playwright, iPhone-sized Chromium) against the app served on `localhost:8767`, with Firebase replaced by the fakes in `mock/` (data lives in the page's localStorage). Also runs the reminder-rule tests.
- `bash calorie-tracker-tests/run-rules.sh`: `rules/attack.mjs` tries to read and change another account's data through `firestore.rules` on the Firestore emulator. Everything cross-account must be BLOCKED; the ALLOWED lines are known, accepted gaps (username lookup, squatting, junk in one's own account).

| Suite | What it covers |
|---|---|
| full | sign-up/in, logging, search, edit, goals, profile, backup restore |
| full2 | period tracker, backup round trip, CSV safety (clock pinned to 1 Dec 2026) |
| account-isolation, -b | deleting an account / resetting periods only touches that account |
| tour, tour-stress | the app tutorial and abuse of it |
| attack-app | outsider attacks through the app: hostile backups, Open Food Facts data, HTML injection |
| username-repair | username records get their email back |
| extras | extras and upsizing on hawker dishes |
| zichar | "zi char" search and local dish names (kung pao, fu yong, har cheong gai...) |
| careless | app left open past midnight; negative numbers in Quick add, Manual and Edit entry |
| fuzz, fuzz2 | rapid random taps; checks screen and storage still agree |
| layout | every screen at 6 sizes, light and dark, for overflow |

When the app changes, update the suite that covers it (selectors such as `#q`, `[data-pick]`, `#addBtn` are used throughout).
