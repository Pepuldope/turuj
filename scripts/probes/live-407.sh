#!/usr/bin/env bash
set -e
npm i --no-save playwright >/dev/null 2>&1
npx playwright install --with-deps chromium >/dev/null 2>&1
node scripts/regression-check.mjs https://turuj.sk R25
