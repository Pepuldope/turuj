#!/usr/bin/env bash
set -u
for u in /nastavenia /nastavenia/upozornenia /en/nastavenia /tipy/jarne-prazdniny; do
  code=$(curl -s -o /tmp/p.html -w '%{http_code}' -A "Mozilla/5.0" "https://turuj.sk$u")
  echo "$u $code $(grep -o 'Ukladať túry do Zdravia\|Upozornenia\|Jarné prázdniny' /tmp/p.html | sort -u | tr '\n' '|')"
done
curl -s -A "Mozilla/5.0" https://turuj.sk/nastavenia | grep -o '/_next/static/chunks/[^"]*\.js' | sort -u > /tmp/chunks
for c in $(cat /tmp/chunks); do
  curl -s -A "Mozilla/5.0" "https://turuj.sk$c" > /tmp/c.js
  grep -q "turuj-start-off" /tmp/c.js && echo "start pref in $c"
  grep -q "health.ask" /tmp/c.js && echo "health.ask in $c"
done
