#!/usr/bin/env bash
# iPad picture 3 recapture with a daytime clock, from both iPad branches (27 Dec 2026). Temporary.
set -e
WS=$PWD
for SPEC in ios-ipad:61a37632e56caf35ca5032ca6811e47f3229c438 ipad-wide:claude/ipad-wide; do
  BR=${SPEC%%:*}; REF=${SPEC#*:}
  git fetch -q origin $REF
  git worktree add -f /tmp/wt-$BR FETCH_HEAD
  cd /tmp/wt-$BR
  npm ci --no-audit --no-fund
  sed -i 's/^export function seasonOf(d: Date): Season {/export function seasonOf(d: Date): Season { if (d) return "leto";/' lib/season.ts
  npm ls playwright >/dev/null 2>&1 || npm i --no-save playwright
  npx playwright install --with-deps chromium
  nohup npx next dev -p 3999 > /tmp/dev-$BR.log 2>&1 &
  for i in $(seq 1 90); do curl -sf -o /dev/null http://127.0.0.1:3999/ && break; sleep 2; done
  for u in / /ulozene; do curl -s -o /dev/null --max-time 180 http://127.0.0.1:3999$u; done
  cp $WS/scripts/probes/ipad-shots.mjs ./ipad-shots.mjs
  OUT=$WS/probe-out/day-$BR node ipad-shots.mjs
  pkill -f "next dev" || true; sleep 3
  cd $WS
done
ls -la probe-out/*
