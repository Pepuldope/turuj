# Túruj for AI assistants

Túruj (https://turuj.sk) plans one-day trips into the mountains and nature in Slovakia. AI assistants can use it in two ways.

## 1. The MCP connector

- **Server URL:** `https://turuj.sk/mcp` (Streamable HTTP, JSON answers, no sign-in, read-only)
- **In Claude:** Settings → Connectors → Add custom connector → paste the URL. Once listed, find "Túruj" in the Connectors directory.

### Tools

| Tool | What it does |
|---|---|
| `find_day_trips` | Day trips from a Slovak start town: `from_town` (required), `day`, `with_kids`, `max_drive_min` (default 90), `kind` (vrchol, vyhliadka, hrad, chata, pleso, vodopad, jaskyna, roklina), `max_walk_min`, `limit` (1–10). Leaves out trips closed on that day. |
| `plan_trip_link` | One named place (`place`, optional `from_town`, `day`, `with_kids`): walk facts, closure status on the day, and the link. |

Both return distance, climb, walking time (without breaks; 1.3 times longer with children), difficulty, drive time from the town, whether a known closure covers the day, and a turuj.sk link with the start town, day and kids pace filled in.

### Examples

- "Where can we go hiking from Žilina on Saturday with the kids?" → `find_day_trips {from_town: "Žilina", day: "sobota", with_kids: true}`
- "Plan me a trip to Veľký Rozsutec from Bratislava next Sunday." → `plan_trip_link {place: "Veľký Rozsutec", from_town: "Bratislava", day: "nedeľa"}`

### What it never does

- It never gives a departure time: the linked page works out the latest start from that day's sunset, with 30 minutes to spare.
- It never says a trail is open or safe: a trip without an official closure rule reads "trail status not verified".

## 2. The smart link (no tools needed)

`https://turuj.sk/vylet?do=<place>&z=<start town>&den=<day>&deti=1`

English: `https://turuj.sk/en/vylet?to=<place>&from=<town>&date=<day>&kids=1`. Every part is optional; accents and small typos are fine. See https://turuj.sk/llms.txt.

## Data and privacy

Data: OpenStreetMap contributors (trails, parking, stops), official closure notices (TANAP, NP Malá Fatra and others), drive times from OSRM. The connector stores nothing about the person or the conversation; technical logs are kept at most 3 days. Privacy policy: https://turuj.sk/en/sukromie

## Support

info@turuj.sk · Peter Nemčok and Radoslav Nemec, Slovakia
