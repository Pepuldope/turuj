#!/usr/bin/env bash
# Live check of custom routes after the 24 Dec 2026 release (production worker address; turuj.sk blocks data-centre machines).
set -u
H=https://turuj.nemcok-peter123.workers.dev
for u in /trasa/kamzik/vlastna /trasa/ostry-rohac/vlastna /trasa/juranova-dolina/vlastna /en/trasa/kamzik/vlastna /trasa/kamzik; do
  code=$(curl -s -o /tmp/p.html -w '%{http_code}' "$H$u")
  echo "$u -> $code, Vlastná trasa: $(grep -o 'Vlastn[^<"]*' /tmp/p.html | head -1), whole-closure rule in page: $(grep -c 'tanap-juranova-dolina' /tmp/p.html)"
done
for s in kamzik ostry-rohac juranova-dolina posed; do
  echo "path map $s: $(curl -s -o /dev/null -w '%{http_code} %{size_download} bytes' $H/data/paths/$s.json)"
done
echo "turuj.sk with a browser UA: $(curl -s -o /dev/null -w '%{http_code}' -A 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' https://turuj.sk/trasa/kamzik/vlastna)"
