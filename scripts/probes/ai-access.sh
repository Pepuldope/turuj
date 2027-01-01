#!/usr/bin/env bash
# One-off (SEO thread, 1 Jan 2027): what text an AI assistant sees on a trip and a town page without running JS. Read-only.
set -u
for path in /trasa/velky-rozsutec /vylety-z/zilina "/trasa/velky-rozsutec?z=zilina"; do
  echo "== $path"
  curl -s -A "Mozilla/5.0 (compatible; Claude-User/1.0)" "https://turuj.sk$path" | python3 -c '
import sys,re,html
h=sys.stdin.read()
h=re.sub(r"<script.*?</script>|<style.*?</style>","",h,flags=re.S)
t=html.unescape(re.sub(r"<[^>]+>"," ",h)); t=re.sub(r"\s+"," ",t)
print(len(t)); print(t[:3500])'
done
exit 0
