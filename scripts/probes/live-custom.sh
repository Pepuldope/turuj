#!/usr/bin/env bash
# Live check of custom routes after the 24 Dec 2026 release.
set -u
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
for u in /trasa/kamzik/vlastna /trasa/ostry-rohac/vlastna /trasa/juranova-dolina/vlastna /en/trasa/kamzik/vlastna /trasa/kamzik /trasa/kremnicky-stit; do
  code=$(curl -s -A "$UA" -o /tmp/p.html -w '%{http_code}' "https://turuj.sk$u")
  echo "$u -> $code | title: $(grep -o '<title>[^<]*' /tmp/p.html | head -1 | cut -c8-) | Odkiaľ pôjdete: $(grep -c 'Odkiaľ pôjdete' /tmp/p.html) | whole-closure rule: $(grep -c 'tanap-juranova-dolina' /tmp/p.html) | custom link: $(grep -c '/vlastna' /tmp/p.html)"
done
for s in kamzik juranova-dolina; do echo "path map $s: $(curl -s -A "$UA" -o /dev/null -w '%{http_code} %{size_download}' https://turuj.sk/data/paths/$s.json)"; done
