#!/usr/bin/env bash
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
for p in / /trasa/kamzik /en/trasa/kamzik /caste-otazky /en/terms /mesto/poprad /ulozene; do
  code=$(curl -sS -A "$UA" -o /tmp/b -w '%{http_code}' "https://turuj.sk$p")
  echo "$p $code"
done
tag=$(curl -sS -A "$UA" -D - -o /dev/null https://turuj.sk/data/trips/kamzik.json | grep -i '^etag' | tr -d '\r')
echo "trip json $tag"
code=$(curl -sS -A "$UA" -o /dev/null -w '%{http_code}' -H "If-None-Match: ${tag#*: }" https://turuj.sk/data/trips/kamzik.json)
echo "trip json again: $code"
curl -sS -A "$UA" -D - -o /dev/null https://turuj.sk/ | grep -i '^etag' | sed 's/^/home /'
curl -sS -A "$UA" https://turuj.sk/en/terms | grep -c 'ŽSR' | sed 's/^/terms ZSR mentions: /'
