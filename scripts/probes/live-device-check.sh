#!/usr/bin/env bash
# Live check after the 27 Dec morning batch (#430): custom route pages, plan steps and the routes page on turuj.sk.
set -u
npm i --no-save playwright >/dev/null 2>&1 && npx playwright install --with-deps chromium >/dev/null 2>&1
for p in /trasa/kamzik/vlastna /en/trasa/kamzik/vlastna /trasa/kamzik/cesty /trasa/kamzik; do
  echo "$p $(curl -s -o /dev/null -w '%{http_code}' -A 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' "https://turuj.sk$p")"
done
for pg in trip-step-2 custom-start custom-route routes; do
  node scripts/device-check.mjs https://turuj.sk --core --page=$pg --jobs=4 | sed -n 1,4p
  grep -E "^## |\*\*" device-check/report.md | head -10
done
node scripts/regression-check.mjs https://turuj.sk R07 R19 R27 | grep -E "^(ok  |FAIL|LOOK)" -A1
