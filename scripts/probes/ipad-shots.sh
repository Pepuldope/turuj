#!/usr/bin/env bash
# iPad App Store screenshots, phone layout on an upright iPad (27 Dec 2026), from branch claude/ipad-wide.
# Summer header forced on THIS runner only (never committed). Temporary: removed when done.
set -e
WS=$PWD
git fetch -q origin claude/ipad-wide
git worktree add -f /tmp/wt FETCH_HEAD
cd /tmp/wt
npm ci --no-audit --no-fund
sed -i 's/^export function seasonOf(d: Date): Season {/export function seasonOf(d: Date): Season { if (d) return "leto";/' lib/season.ts
grep -n "seasonOf(d" lib/season.ts
npm ls playwright >/dev/null 2>&1 || npm i --no-save playwright
npx playwright install --with-deps chromium
nohup npx next dev -p 3999 > /tmp/dev.log 2>&1 &
for i in $(seq 1 90); do curl -sf -o /dev/null http://127.0.0.1:3999/ && break; sleep 2; done
for u in / /trasa/sitno /ulozene /vylety-z/zvolen; do curl -s -o /dev/null --max-time 180 http://127.0.0.1:3999$u; done
cp $WS/scripts/probes/ipad-shots.mjs ./ipad-shots.mjs
OUT=$WS/probe-out/ipad3 node ipad-shots.mjs
ls -la $WS/probe-out/ipad3
