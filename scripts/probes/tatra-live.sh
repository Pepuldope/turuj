#!/usr/bin/env bash
# Live check after PR 452 (Tatra routes on marked trails): pages answer and show the trip.
for p in /trasa/hruba-kopa /trasa/siva-kopa /en/trasa/siva-kopa /trasa/sivy-vrch /trasa/kvetnicove-pleso-vysne-hagy /trasa/ostry-rohac /trasa/velke-hincovo-pleso /trasa/velke-rohacske-pleso /trasa/kmetov-vodopad /trasa/demanovska-ladova-jaskyna /; do
  code=$(curl -s -o /tmp/pg.html -w '%{http_code}' -A 'Mozilla/5.0 (Macintosh) Chrome/131' "https://turuj.sk$p")
  echo "$p $code $(grep -o '<title>[^<]*' /tmp/pg.html | head -1 | cut -c8-90)"
done
curl -s -A 'Mozilla/5.0' https://turuj.sk/data/trips/hruba-kopa.json | head -c 200; echo
