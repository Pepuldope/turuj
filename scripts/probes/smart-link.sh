#!/usr/bin/env bash
# One-off (1 Jan 2027): the smart link and the MCP server on this branch's preview. Read-only.
set -u
P=https://project-thread-xzc8kv-turuj.nemcok-peter123.workers.dev
for q in "/vylet?do=Velky%20Rozsutec&z=zo%20Ziliny&den=sobota&deti=1" "/en/vylet?to=Bradlo&from=Bratislava" "/vylet?z=Poprad" "/vylet?do=Lomnick%C3%BD%20%C5%A1t%C3%ADt" "/vylet?do=Spi%C5%A1sk%C3%BD%20hrad&z=Ko%C5%A1ice&den=2027-01-10"; do
  curl -s -o /dev/null -w "%{http_code} %{time_total}s $q -> %{redirect_url}\n" "$P$q"
done
echo "== trip page after the link (status, title)"
curl -s -L "$P/vylet?do=Rozsutec&z=Zilina&den=sobota" -o /tmp/t.html -w "%{http_code} %{url_effective}\n"; grep -o '<title>[^<]*' /tmp/t.html
echo "== llms.txt section"; curl -s "$P/llms.txt" | sed -n '/## Link to a trip/,/## Trips from/p' | head -30
mcp() { curl -s -X POST "$P/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -w "\n[%{http_code} %{time_total}s]\n" -d "$1"; }
echo "== mcp initialize"; mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}' | head -c 600; echo
echo "== notification"; mcp '{"jsonrpc":"2.0","method":"notifications/initialized"}'
echo "== tools/list"; mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | head -c 300; echo
echo "== find_day_trips"; mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"find_day_trips","arguments":{"from_town":"Žilina","day":"sobota","with_kids":true,"limit":4}}}' | python3 -c 'import sys,json;t=sys.stdin.read();print(t[-30:]);d=json.loads(t[:t.rindex("\n[")]);print(json.dumps(d["result"]["structuredContent"],ensure_ascii=False,indent=1)[:2500])'
echo "== plan_trip_link"; mcp '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"plan_trip_link","arguments":{"place":"Veľký Rozsutec","from_town":"Bratislava","day":"nedeľa"}}}' | head -c 1500; echo
echo "== find (no kids, Bratislava, hrad)"; mcp '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"find_day_trips","arguments":{"from_town":"Bratislava","kind":"hrad","limit":5}}}' | python3 -c 'import sys,json;t=sys.stdin.read();print(t[-30:]);d=json.loads(t[:t.rindex("\n[")]);[print(x["name"],x.get("drive_one_way_min"),x["closure_on_day"],x["url"]) for x in d["result"]["structuredContent"]["trips"]]'
echo "== GET /mcp"; curl -s -w " [%{http_code}]\n" "$P/mcp"
echo "== robots"; curl -s "$P/robots.txt" | grep -n mcp
exit 0
