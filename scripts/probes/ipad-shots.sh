#!/usr/bin/env bash
# iPad App Store screenshots (27 Dec 2026). Summer header forced on THIS runner only (never committed).
set -e
npm ci --no-audit --no-fund
sed -i 's/^export function seasonOf(d: Date): Season {/export function seasonOf(d: Date): Season { if (d) return "leto";/' lib/season.ts
grep -n "seasonOf(d" lib/season.ts
npm ls playwright >/dev/null 2>&1 || npm i --no-save playwright
npx playwright install --with-deps chromium
nohup npx next dev -p 3999 > /tmp/dev.log 2>&1 &
for i in $(seq 1 90); do curl -sf -o /dev/null http://127.0.0.1:3999/ && break; sleep 2; done
for u in / /trasa/sitno /ulozene /vylety-z/zvolen; do curl -s -o /dev/null --max-time 180 http://127.0.0.1:3999$u; done
node scripts/probes/ipad-shots.mjs
ls -la probe-out/ipad
