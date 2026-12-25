#!/usr/bin/env bash
# Is /api/statistiky public again (status code + JSON shape only)?
set -uo pipefail
curl -s -A "Mozilla/5.0 (probe)" -o /tmp/s.json -w "status %{http_code}\n" https://turuj.sk/api/statistiky
head -c 120 /tmp/s.json | sed 's/[0-9]/#/g'; echo
