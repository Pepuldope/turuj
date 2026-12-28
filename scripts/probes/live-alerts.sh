#!/bin/bash
# Live check after the 28 Dec batch (C314): the push route knows the app's weather watch, the settings page is up.
set -u
mkdir -p probe-out
o=probe-out/live-alerts.txt
T=$(printf 'ab%.0s' $(seq 1 32))
echo "watch (sandbox token, expect planned:false):" | tee $o
curl -s -X POST https://turuj.sk/api/push -H "Origin: https://turuj.sk" -H "Referer: https://turuj.sk/ulozene" -H "Content-Type: application/json" \
  -d "{\"action\":\"watch\",\"sub\":{\"apns\":\"$T\",\"env\":\"sandbox\"},\"slug\":\"sitno\",\"job\":{\"lat\":48.4,\"lon\":18.87,\"from\":1,\"to\":2}}" | head -c 300 | tee -a $o; echo | tee -a $o
for p in /nastavenia /en/nastavenia /trasa/sitno; do echo "$p $(curl -s -o /dev/null -w '%{http_code}' https://turuj.sk$p)" | tee -a $o; done
