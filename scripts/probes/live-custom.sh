#!/usr/bin/env bash
# Live check of custom routes after the 24 Dec 2026 release.
set -u
for u in /trasa/kamzik/vlastna /trasa/ostry-rohac/vlastna /trasa/juranova-dolina/vlastna /en/trasa/kamzik/vlastna /trasa/kamzik; do
  code=$(curl -s -o /tmp/p.html -w '%{http_code}' "https://turuj.sk$u?nepocitat=1")
  echo "$u -> $code, Vlastná trasa: $(grep -c 'lastn' /tmp/p.html), whole-closure rule in page: $(grep -c 'tanap-juranova-dolina' /tmp/p.html)"
done
for s in kamzik ostry-rohac juranova-dolina posed; do
  echo "path map $s: $(curl -s -o /dev/null -w '%{http_code} %{size_download} bytes' https://turuj.sk/data/paths/$s.json)"
done
echo "home: $(curl -s -o /dev/null -w '%{http_code}' https://turuj.sk/)"
