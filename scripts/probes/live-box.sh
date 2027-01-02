#!/usr/bin/env bash
# Is the 2 Jan batch live? Looks for the new "Boli ste tam?" box text in the live /ulozene JS.
set -u
UA="Mozilla/5.0 (turuj probe)"
html=$(curl -sL -A "$UA" https://turuj.sk/ulozene)
echo "ulozene html bytes: ${#html}"
found=0
for js in $(echo "$html" | grep -oE '/_next/static/[^"]+\.js' | sort -u); do
  body=$(curl -sL -A "$UA" "https://turuj.sk$js")
  if echo "$body" | grep -q "Zmazať tento plán"; then echo "FOUND box text in $js"; found=1; fi
  if echo "$body" | grep -q "Boli sme tu"; then echo "OLD text still in $js"; fi
done
echo "box live: $found"
echo "vylet status: $(curl -s -o /dev/null -w '%{http_code}' -A "$UA" https://turuj.sk/vylet)"
