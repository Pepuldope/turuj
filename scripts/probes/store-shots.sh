#!/usr/bin/env bash
# App Store screenshots of the live site as the iPhone app shows it (6.9", 1320x2868), into probe-out/store/.
set -euo pipefail
npm i --no-save --prefix "$RUNNER_TEMP/pw" playwright >/dev/null
(cd "$RUNNER_TEMP/pw" && npx playwright install --with-deps chromium >/dev/null)
BASE="https://project-thread-usl729-turuj.nemcok-peter123.workers.dev" NODE_PATH="$RUNNER_TEMP/pw/node_modules" node scripts/probes/store-shots.js
