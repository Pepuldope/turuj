import { describe, expect, it } from "vitest";
import { handleMcp, TOOLS, type McpData } from "@/lib/mcp";
import type { TripListItem } from "@/lib/tripDb";

const item = (slug: string, name: string, o: Partial<TripListItem> = {}): TripListItem => ({
  slug, name, region: "mala-fatra", region_name: "Malá Fatra",
  destination: { name, kind: "vrchol", lat: 49.2, lon: 19.1, ele_m: 1610 },
  difficulty: "tazka", family_friendly: false, distance_m: 9400, ascent_m: 960, duration_min: 400, rank: 90,
  drive_min: 38, total_min: 476, closed: false, url: `/trasa/${slug}`, ...o,
});
const LIST = [
  item("velky-rozsutec", "Veľký Rozsutec", { rank: 95 }),
  item("strecno", "Hrad Strečno", { rank: 98, family_friendly: true, duration_min: 45, drive_min: 15, destination: { name: "Hrad Strečno", kind: "hrad", lat: 49.17, lon: 18.86, ele_m: 400 } }),
  item("krivan", "Kriváň", { rank: 100, drive_min: 120, closed: true }),
  item("sutovsky-vodopad", "Šútovský vodopád", { rank: 80, closed: true }),
];
const data: McpData = {
  today: "2027-01-01",
  siteUrl: "https://turuj.sk",
  towns: [{ id: "zilina", name: "Žilina" }, { id: "bratislava", name: "Bratislava" }],
  names: async () => LIST.map((t) => ({ slug: t.slug, name: t.name, rank: t.rank })),
  list: async () => LIST,
  hasRules: (slug) => slug !== "velky-rozsutec",
};
const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, data)) as { result: { isError: boolean; structuredContent: Record<string, unknown> } };
  return r.result;
};

describe("MCP server", () => {
  it("initializes and lists two read-only tools", async () => {
    const init = (await handleMcp({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18" } }, data)) as { result: { protocolVersion: string } };
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(await handleMcp({ jsonrpc: "2.0", method: "notifications/initialized" }, data)).toBeNull();
    expect(TOOLS.map((t) => t.name)).toEqual(["find_day_trips", "plan_trip_link"]);
    expect(TOOLS.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("finds open trips within the drive, best known first, with a filled-in link", async () => {
    const r = await call("find_day_trips", { from_town: "zo Žiliny", day: "sobota" });
    const trips = r.structuredContent.trips as { name: string; url: string }[];
    // Kriváň is closed and too far, Šútovský vodopád closed: neither is offered.
    expect(trips.map((t) => t.name)).toEqual(["Hrad Strečno", "Veľký Rozsutec"]);
    expect(trips[0].url).toBe("https://turuj.sk/trasa/strecno?z=zilina&den=2027-01-02");
  });

  it("with kids: family trips only and the kids pace in the link", async () => {
    const r = await call("find_day_trips", { from_town: "Žilina", with_kids: true });
    const trips = r.structuredContent.trips as { name: string; url: string; walk: { walking_time_min: number } }[];
    expect(trips.map((t) => t.name)).toEqual(["Hrad Strečno"]);
    expect(trips[0].walk.walking_time_min).toBe(59);
    expect(trips[0].url).toBe("https://turuj.sk/trasa/strecno?z=zilina&deti=1");
  });

  it("never calls a trail open: no rule reads as not verified, a closure as closed", async () => {
    const r = await call("plan_trip_link", { place: "Rozsutec", from_town: "Žilina", day: "2027-01-10" });
    expect(r.structuredContent.closure_on_day).toMatch(/not verified/);
    expect(r.structuredContent.url).toBe("https://turuj.sk/trasa/velky-rozsutec?z=zilina&den=2027-01-10");
    const k = await call("plan_trip_link", { place: "Krivan" });
    expect(k.structuredContent.closure_on_day).toMatch(/^closed/);
    expect(JSON.stringify(r)).not.toMatch(/\d{1,2}:\d{2}/); // no clock times
  });

  it("says plainly what it didn't understand", async () => {
    expect((await call("find_day_trips", { from_town: "Vienna" })).isError).toBe(true);
    expect((await call("plan_trip_link", { place: "Eiffel Tower" })).isError).toBe(true);
    expect((await call("plan_trip_link", { place: "Kriváň", day: "next year" })).isError).toBe(true);
    const bad = (await handleMcp({ jsonrpc: "2.0", id: 5, method: "resources/list" }, data)) as { error: { code: number } };
    expect(bad.error.code).toBe(-32601);
  });
});
