#!/usr/bin/env bash
# One request to the live home: is the 1 Jan batch (bottom bar with Z mesta + Nastavenia) served?
set -u
html=$(curl -sL -A "Mozilla/5.0 (turuj probe)" https://turuj.sk/)
echo "bytes: ${#html}"
for s in 'Hlavné menu' 'Z mesta' 'home-wait' 'Účet</'; do
  printf '%-14s %s\n' "$s" "$(grep -o "$s" <<<"$html" | wc -l)"
done
