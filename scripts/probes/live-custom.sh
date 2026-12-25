#!/usr/bin/env bash
# One-off: check the 25 Dec batch on turuj.sk (browser UA; bare curl gets the bot rule's 403).
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
for u in /trasa/bratislavsky-hrad/vlastna /en/trasa/bratislavsky-hrad/vlastna /trasa/kamzik /data/paths/bratislavsky-hrad.json; do
  echo "$u $(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "https://turuj.sk$u")"
done
found=no
for c in $(curl -s -A "$UA" https://turuj.sk/trasa/bratislavsky-hrad/vlastna | grep -o '_next/static/chunks/[a-z0-9]*\.js' | sort -u); do
  if curl -s -A "$UA" "https://turuj.sk/$c" | grep -q "Bod {n} na chodn"; then found="yes ($c)"; break; fi
done
echo "new custom route code live: $found"
