#!/usr/bin/env bash
# One-off (19 Dec): why Workers hit 100k requests/day. Prints totals only, no IPs.
set -u
echo "== live check"
for p in / /trasa/kamzik /data/home-list.json; do
  printf '%s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' "https://turuj.sk$p"
done
A="$CLOUDFLARE_ACCOUNT_ID"
since=$(date -u -d '-30 hours' +%Y-%m-%dT%H:%M:%SZ); until=$(date -u +%Y-%m-%dT%H:%M:%SZ)
q() { curl -s https://api.cloudflare.com/client/v4/graphql -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: application/json' --data "$1"; }
echo "== worker invocations per hour"
q "{\"query\":\"{viewer{accounts(filter:{accountTag:\\\"$A\\\"}){workersInvocationsAdaptive(limit:200,filter:{datetime_geq:\\\"$since\\\",datetime_leq:\\\"$until\\\"},orderBy:[datetimeHour_ASC]){sum{requests errors subrequests} dimensions{datetimeHour scriptName status}}}}}\"}" | python3 -c '
import json,sys
d=json.load(sys.stdin)
if d.get("errors"): print("ERR",d["errors"]); sys.exit()
for r in d["data"]["viewer"]["accounts"][0]["workersInvocationsAdaptive"]:
  x=r["dimensions"];s=r["sum"];print(x["datetimeHour"],x["scriptName"],x["status"],s["requests"],s["errors"],s["subrequests"])'
echo "== zones"
curl -s "https://api.cloudflare.com/client/v4/zones?per_page=5" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("success"),[z["name"]+" "+z["id"] for z in d.get("result") or []],d.get("errors"))'
Z=$(curl -s "https://api.cloudflare.com/client/v4/zones?name=turuj.sk" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import json,sys;r=json.load(sys.stdin).get("result") or [];print(r[0]["id"] if r else "")')
if [ -n "$Z" ]; then
  s2=$(date -u -d '-3 hours' +%Y-%m-%dT%H:%M:%SZ)
  for dim in clientRequestPath userAgent clientAsn; do
    echo "== top $dim last 3 h"
    q "{\"query\":\"{viewer{zones(filter:{zoneTag:\\\"$Z\\\"}){httpRequestsAdaptiveGroups(limit:25,filter:{datetime_geq:\\\"$s2\\\",datetime_leq:\\\"$until\\\"},orderBy:[count_DESC]){count dimensions{$dim}}}}}\"}" | python3 -c '
import json,sys
d=json.load(sys.stdin)
if d.get("errors"): print("ERR",d["errors"]); sys.exit()
for r in d["data"]["viewer"]["zones"][0]["httpRequestsAdaptiveGroups"]: print(r["count"], list(r["dimensions"].values())[0][:150])'
  done
fi
echo "== visitors (D1)"
npx -y wrangler@4 d1 execute mountour-visits --remote --json --command "select day, count(*) n from visit_day where day >= '2026-12-14' group by day order by day" 2>&1 | tail -30
