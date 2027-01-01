#!/usr/bin/env bash
# One-off (SEO thread, 1 Jan 2027): does turuj.sk answer plain visitors from data centres (where AI
# assistants fetch pages for a user), and what does Cloudflare show for AI assistant traffic? Read-only.
set -u
echo "== live fetch from a GitHub runner"
for path in / /llms.txt /robots.txt /sitemap.xml /trasa/velky-rozsutec /vylety-z/zilina /en; do
  for ua in "Mozilla/5.0 (X11; Linux x86_64) Chrome/131 Safari/537.36" "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot" "Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)"; do
    code=$(curl -s -o /tmp/p.html -w "%{http_code}" -A "$ua" "https://turuj.sk$path")
    t=$(grep -o '<title>[^<]*' /tmp/p.html | head -1)
    echo "$code $path [${ua:0:40}] $t"
  done
done
H=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN")
echo "== token"
curl -s "${H[@]}" https://api.cloudflare.com/client/v4/user/tokens/verify | head -c 400; echo
ZONE=$(curl -s "${H[@]}" "https://api.cloudflare.com/client/v4/zones?name=turuj.sk" | python3 -c 'import sys,json;d=json.load(sys.stdin);print((d.get("result") or [{}])[0].get("id",""));print(d.get("errors"),file=sys.stderr)')
echo "zone=${ZONE:0:6}..."
[ -z "$ZONE" ] && exit 0
echo "== bot management"
curl -s "${H[@]}" "https://api.cloudflare.com/client/v4/zones/$ZONE/bot_management" | head -c 1500; echo
echo "== security level"
curl -s "${H[@]}" "https://api.cloudflare.com/client/v4/zones/$ZONE/settings/security_level" | head -c 400; echo
echo "== custom firewall rules"
curl -s "${H[@]}" "https://api.cloudflare.com/client/v4/zones/$ZONE/rulesets/phases/http_request_firewall_custom/entrypoint" | head -c 3000; echo
echo "== firewall events last 24h by action + UA"
SINCE=$(date -u -d '-23 hours' +%Y-%m-%dT%H:%M:%SZ)
Q='{"query":"query($z:String!,$s:Time!){viewer{zones(filter:{zoneTag:$z}){firewallEventsAdaptiveGroups(limit:40,filter:{datetime_gt:$s},orderBy:[count_DESC]){count dimensions{action source userAgent}}}}}","variables":{"z":"'$ZONE'","s":"'$SINCE'"}}'
curl -s "${H[@]}" -H "Content-Type: application/json" -d "$Q" https://api.cloudflare.com/client/v4/graphql | python3 -c '
import sys,json
d=json.load(sys.stdin)
if d.get("errors"): print(d["errors"]); sys.exit()
for g in d["data"]["viewer"]["zones"][0]["firewallEventsAdaptiveGroups"]:
  x=g["dimensions"]; print(g["count"], x["action"], x["source"], x["userAgent"][:110])'
exit 0
