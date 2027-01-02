#!/usr/bin/env bash
# One-off (2 Jan 2027): smart link + MCP server live on turuj.sk. Read-only.
set -u
P=https://turuj.sk
for q in "/vylet?do=Velky%20Rozsutec&z=zo%20Ziliny&den=sobota&deti=1" "/en/vylet?to=Bradlo&from=Bratislava" "/vylet?z=Poprad"; do
  curl -s -o /dev/null -w "%{http_code} $q -> %{redirect_url}\n" "$P$q"
done
mcp() { curl -s -X POST "$P/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -w "\n[%{http_code} %{time_total}s]\n" -d "$1"; }
mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}' | head -c 200; echo
mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"find_day_trips","arguments":{"from_town":"Bratislava","limit":3}}}' | grep -o '"url":"[^"]*"\|\[[0-9]* [0-9.]*s\]'
curl -s "$P/llms.txt" | grep -c "/mcp"
exit 0
