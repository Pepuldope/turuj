/**
 * Túruj for AI assistants (Peter, 1 Jan 2027: "we go for it"): a small MCP server at /mcp, so Claude (a connector)
 * and ChatGPT (an app, where its apps are offered) can find day trips and hand the person a link with the plan
 * already filled in. Read-only, no accounts, no personal data: a start town, a day and "with kids" at most.
 *
 * Streamable HTTP without sessions: each POST is one JSON-RPC message, answered as JSON
 * (https://modelcontextprotocol.io/specification/2025-06-18/basic/transports). Kept without the SDK: the Worker
 * has 10 ms of CPU, and the three methods below are all a client needs.
 *
 * Safety rules of the site hold here too: no departure times (the trip page works them out from the day's sunset,
 * SAFE_MARGIN_MIN before it), and a trip with no closure rule is "not verified", never "open".
 */
import { matchTown, matchTrip, readDay, type LinkTown, type LinkTrip } from "@/lib/smartLink";
import type { TripListItem } from "@/lib/tripDb";

export const MCP_PROTOCOL = "2025-06-18";
const SUPPORTED = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);

export interface McpData {
  today: string;
  siteUrl: string;
  towns: readonly LinkTown[];
  names: () => Promise<LinkTrip[]>;
  /** Every main route with drive minutes from `town` (null = none) and whether a closure rule covers `date`. */
  list: (town: string | null, date: string) => Promise<TripListItem[]>;
  /** Slugs that have at least one closure rule: the others are "not verified". */
  hasRules: (slug: string) => boolean;
}

const KINDS = ["vrchol", "vyhliadka", "hrad", "chata", "pleso", "vodopad", "jaskyna", "roklina"] as const;
const KIND_EN: Record<string, string> = {
  vrchol: "peak", vyhliadka: "viewpoint or lookout tower", hrad: "castle or ruin", chata: "mountain hut",
  pleso: "tarn or lake", vodopad: "waterfall", jaskyna: "show cave", roklina: "gorge", ine: "other",
};

const DIFFICULTY_EN: Record<string, string> = { lahka: "easy", stredna: "moderate", tazka: "hard" };

const DAY_HELP = "Day of the trip: YYYY-MM-DD, or dnes/today, zajtra/tomorrow, sobota/saturday or another weekday (up to 30 days ahead). Default today.";

export const TOOLS = [
  {
    name: "find_day_trips",
    title: "Find day trips in Slovakia",
    description:
      "Day trips into the mountains and nature in Slovakia (peaks, castles, viewpoints, caves, tarns, waterfalls, gorges) from a Slovak start town, with drive time, walk length, climb and walking time, and a link that opens the trip on turuj.sk with the start, day and kids pace already filled in. Use it when someone asks where to go for a hike or trip in Slovakia. Always give the person the link: the page shows parking, bus or train, closures and the latest time to set off to be back before dark.",
    inputSchema: {
      type: "object",
      properties: {
        from_town: { type: "string", description: "Start town in Slovakia, e.g. Bratislava, Žilina, Banská Bystrica, Poprad, Košice." },
        day: { type: "string", description: DAY_HELP },
        with_kids: { type: "boolean", description: "Children come along: only family-friendly trips, walking times 1.3 times longer on the page." },
        max_drive_min: { type: "integer", minimum: 10, maximum: 180, description: "Longest drive one way, minutes. Default 90." },
        kind: { type: "string", enum: [...KINDS], description: "Only one kind of goal: vrchol (peak), vyhliadka (viewpoint), hrad (castle), chata (hut), pleso (tarn), vodopad (waterfall), jaskyna (cave), roklina (gorge)." },
        max_walk_min: { type: "integer", minimum: 30, maximum: 720, description: "Longest walking time of the whole walk, minutes, without breaks." },
        limit: { type: "integer", minimum: 1, maximum: 10, description: "How many trips, default 6." },
      },
      required: ["from_town"],
      additionalProperties: false,
    },
    annotations: { title: "Find day trips in Slovakia", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "plan_trip_link",
    title: "Link to a planned trip",
    description:
      "One named place in Slovakia (e.g. Veľký Rozsutec, Kriváň, Bradlo, Spišský hrad): its walk facts, whether a known closure covers the day, and a turuj.sk link with the start town, day and kids pace filled in. Use it when someone asks for a trip to a specific place. Don't state a departure time yourself: the linked page works out the latest start from that day's sunset.",
    inputSchema: {
      type: "object",
      properties: {
        place: { type: "string", description: "The place as people name it; accents and small typos are fine." },
        from_town: { type: "string", description: "Start town in Slovakia (optional)." },
        day: { type: "string", description: DAY_HELP },
        with_kids: { type: "boolean", description: "Children come along." },
      },
      required: ["place"],
      additionalProperties: false,
    },
    annotations: { title: "Link to a planned trip", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

type Json = Record<string, unknown>;
interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Json;
}

const rpcError = (id: RpcMessage["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const result = (id: RpcMessage["id"], r: unknown) => ({ jsonrpc: "2.0", id, result: r });

/** The link the person opens: the trip page with ?z= (town id), ?den= and ?deti=1, as the smart link would send. */
function tripUrl(siteUrl: string, slug: string, town: LinkTown | null, day: string | null, kids: boolean): string {
  const q = new URLSearchParams();
  if (town) q.set("z", town.id);
  if (day) q.set("den", day);
  if (kids) q.set("deti", "1");
  const s = q.toString();
  return `${siteUrl}/trasa/${slug}${s ? `?${s}` : ""}`;
}

function closureStatus(t: TripListItem, hasRules: boolean): string {
  if (t.closed) return "closed on this day by an official closure (see the page for until when)";
  return hasRules ? "no known closure on this day" : "trail status not verified (no closure rule kept for it); check on the day";
}

function tripFacts(t: TripListItem, data: McpData, town: LinkTown | null, day: string, kids: boolean, dayGiven: boolean) {
  return {
    name: t.name,
    kind: KIND_EN[t.destination.kind] ?? t.destination.kind,
    area: t.region_name,
    walk: { distance_km: Math.round(t.distance_m / 100) / 10, ascent_m: Math.round(t.ascent_m), walking_time_min: kids ? Math.round(t.duration_min * 1.3) : t.duration_min, difficulty: DIFFICULTY_EN[t.difficulty] ?? t.difficulty },
    family_friendly: t.family_friendly,
    ...(t.drive_min !== null ? { drive_one_way_min: t.drive_min } : {}),
    ...(t.destination.ele_m !== null ? { elevation_m: t.destination.ele_m } : {}),
    closure_on_day: closureStatus(t, data.hasRules(t.slug)),
    url: tripUrl(data.siteUrl, t.slug, town, dayGiven ? day : null, kids),
  };
}

const NOTE =
  "Give the person the url: it opens the plan on turuj.sk with these choices filled in, and shows parking, bus or train, entry fees, closures and the latest time to set off to be back before dark. Times are estimates without breaks; weather and fitness decide on the day. Don't promise a trail is open or safe.";

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null;
}
function int(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
}

async function callTool(name: string, args: Json, data: McpData): Promise<{ text: string; structured?: Json; isError?: boolean }> {
  const dayAsked = str(args.day);
  const day = dayAsked ? readDay(dayAsked, data.today) : data.today;
  if (dayAsked && !day) return { text: `Unknown or too distant day "${dayAsked}". ${DAY_HELP}`, isError: true };
  const kids = args.with_kids === true;
  const townAsked = str(args.from_town);
  const town = townAsked ? matchTown(data.towns, townAsked) : null;

  if (name === "find_day_trips") {
    if (!town) return { text: `Unknown start town "${townAsked ?? ""}". Use a Slovak town, e.g. Bratislava, Trnava, Nitra, Žilina, Martin, Banská Bystrica, Poprad, Prešov, Košice.`, isError: true };
    const maxDrive = int(args.max_drive_min, 10, 180, 90);
    const maxWalk = int(args.max_walk_min, 30, 720, 720);
    const limit = int(args.limit, 1, 10, 6);
    const kind = str(args.kind);
    const all = await data.list(town.id, day as string);
    const fit = all
      .filter((t) => t.drive_min !== null && t.drive_min <= maxDrive && !t.closed && (kids ? t.family_friendly : true) && (kind ? t.destination.kind === kind : true) && (kids ? t.duration_min * 1.3 : t.duration_min) <= maxWalk)
      .sort((a, b) => b.rank - a.rank || (a.drive_min as number) - (b.drive_min as number))
      .slice(0, limit);
    const trips = fit.map((t) => tripFacts(t, data, town, day as string, kids, dayAsked !== null));
    const structured = { from_town: town.name, day, with_kids: kids, trips, more: `${data.siteUrl}/vylety-z/${town.id}`, note: NOTE };
    return { text: JSON.stringify(structured), structured };
  }

  if (name === "plan_trip_link") {
    const place = str(args.place);
    const hit = place ? matchTrip(await data.names(), place) : null;
    if (!hit) return { text: `No trip found for "${place ?? ""}" on turuj.sk. Try the place's Slovak name, or find_day_trips from a town.`, isError: true };
    const t = (await data.list(town?.id ?? null, day as string)).find((x) => x.slug === hit.slug);
    if (!t) return { text: `No trip found for "${place}".`, isError: true };
    const structured = { ...tripFacts(t, data, town, day as string, kids, dayAsked !== null), day, with_kids: kids, ...(townAsked && !town ? { from_town_not_found: townAsked } : {}), note: NOTE };
    return { text: JSON.stringify(structured), structured };
  }

  return { text: `Unknown tool ${name}`, isError: true };
}

/** One JSON-RPC message in, its answer out (null for a notification, which gets no answer). */
export async function handleMcp(msg: RpcMessage, data: McpData): Promise<Json | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg?.id, -32600, "Invalid request");
  const isNotification = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return result(msg.id, {
        protocolVersion: SUPPORTED.has(asked) ? asked : MCP_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "turuj", title: "Túruj – day trips in Slovakia", version: "1.0.0", websiteUrl: data.siteUrl },
        instructions:
          "Túruj (turuj.sk) plans one-day trips into the mountains and nature in Slovakia. Use find_day_trips for 'where to go from <town>' and plan_trip_link for a named place. Always hand the person the returned url; never state a departure time or that a trail is open or safe.",
      });
    }
    case "ping":
      return isNotification ? null : result(msg.id, {});
    case "tools/list":
      return result(msg.id, { tools: TOOLS });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Json;
      const out = await callTool(name, args, data);
      return result(msg.id, { content: [{ type: "text", text: out.text }], ...(out.structured ? { structuredContent: out.structured } : {}), isError: out.isError === true });
    }
    default:
      if (isNotification) return null;
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
