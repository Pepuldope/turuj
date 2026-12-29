#!/usr/bin/env bash
# Live check after PR 452: turuj.sk challenges GitHub's IPs, so the live Worker's own workers.dev address (same deploy).
for p in /trasa/hruba-kopa /trasa/siva-kopa /en/trasa/siva-kopa /trasa/sivy-vrch /trasa/kvetnicove-pleso-vysne-hagy /trasa/ostry-rohac /trasa/velke-hincovo-pleso /trasa/velke-rohacske-pleso /trasa/kmetov-vodopad /trasa/demanovska-ladova-jaskyna /trasa/belianska-kopa-biela-voda-ina-cesta; do
  code=$(curl -s -o /tmp/pg.html -w '%{http_code}' -A 'Mozilla/5.0 (Macintosh) Chrome/131' "https://turuj.nemcok-peter123.workers.dev$p?nepocitat=1")
  echo "LIVE $p $code $(grep -o '<title>[^<]*' /tmp/pg.html | head -1 | cut -c8-90) | $(grep -o 'Hrubá kopa[^<]\{0,40\}\|po značke[^<]\{0,30\}' /tmp/pg.html | head -1)"
done
