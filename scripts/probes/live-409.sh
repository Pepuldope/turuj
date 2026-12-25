#!/usr/bin/env bash
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
for p in / /trasa/krivan /trasa/hruba-kopa /en/trasa/siva-kopa /trasa/ostry-rohac /trasa/pusty-hrad /api/auth/me; do
  code=$(curl -sS -A "$UA" -o /tmp/b -w '%{http_code}' "https://turuj.sk$p")
  echo "$p $code $(grep -o 'dočasne stiahnutý\|temporarily' /tmp/b | head -1)"
done
