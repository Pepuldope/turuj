#!/usr/bin/env bash
# Live check for PR #403: App Store link on /aplikacia and the Safari App Store strip meta tag.
set -u
mkdir -p probe-out
exec > >(tee probe-out/app-store-live.txt) 2>&1
for path in /aplikacia /en/aplikacia /caste-otazky; do
  html=$(curl -s -m 30 -A "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" "https://turuj.sk$path")
  echo "== $path ($(echo "$html" | wc -c) bytes)"
  echo "$html" | grep -o 'apple-itunes-app" content="[^"]*"' | head -1
  echo "$html" | grep -o 'apps.apple.com[^"]*' | head -1
  echo "$html" | grep -o 'Na iPhone si Túruj stiahnete z App Store\|On iPhone you download Túruj\|appka Túruj zadarmo v App Store' | head -2
done
