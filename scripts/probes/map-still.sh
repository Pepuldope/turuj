#!/usr/bin/env bash
UA="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"
for u in /trasa/kamzik/vlastna /en/trasa/kamzik/vlastna; do echo "$u $(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "https://turuj.sk$u")"; done
h=$(curl -s -A "$UA" https://turuj.sk/trasa/kamzik/vlastna)
for js in $(echo "$h" | grep -oE '/_next/static/chunks/[^"]+\.js' | sort -u); do curl -s -A "$UA" "https://turuj.sk$js" | grep -q "trackResize:!1" && echo "new map code live in $js"; done
true
