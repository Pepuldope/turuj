#!/usr/bin/env bash
# Is the batch of 30 Dec (PR 455) live? Looks for the map-grow event name in the live trip page's scripts.
set -u
page=$(curl -s -A "Mozilla/5.0 (turuj probe)" https://turuj.sk/trasa/kamzik)
echo "page bytes: ${#page}"
found=0
for c in $(echo "$page" | grep -o '/_next/static/chunks/[^"]*\.js' | sort -u); do
  if curl -s "https://turuj.sk$c" | grep -q "turuj:map-grow"; then echo "FOUND in $c"; found=1; break; fi
done
[ "$found" = 1 ] && echo "LIVE: map-grow code is served" || { echo "NOT FOUND"; exit 1; }
