#!/usr/bin/env bash
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
for p in / /trasa/krivan /trasa/cachticky-hrad /mesto/poprad /ulozene /en/ulozene /sukromie /api/auth/me; do
  code=$(curl -sS -A "$UA" -o /tmp/b -w '%{http_code}' "https://turuj.sk$p")
  echo "$p $code"
done
curl -sS -A "$UA" https://turuj.sk/sw.js | grep -c 'en/ulozene' | sed 's/^/sw en\/ulozene mentions: /'
curl -sS -A "$UA" https://turuj.sk/sukromie | grep -c 'odtlačkom IP adresy' | sed 's/^/privacy new line: /'
