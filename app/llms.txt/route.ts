import { getAllTrails, getAllTripSlugs, getTripIndex } from "@/lib/tripFiles";
import { closureManager, closurePeriod } from "@/lib/closures";
import { BIG_TOWNS } from "@/lib/townTrips";
import { getTowns } from "@/lib/trips";
import { townGenitive } from "@/lib/townNames";
import { EN_TRIPS_AHEAD, SITE_DESCRIPTION, SITE_NAME, absoluteUrl } from "@/lib/site";

// A plain-text guide for AI assistants and AI search (the llms.txt proposal, llmstxt.org): what
// the site is, which pages answer which questions, and the best-known trips. Built once per deploy.
export const dynamic = "force-static";

const TOP = 40;

export async function GET() {
  const all = await getAllTrails();
  const trails = all.slice(0, TOP);
  // F8: the sitemap lists the main routes, plus the other routes of the well-known places (C43); the rest (other variants, /okruh) are reached from their main page.
  const mainCount = all.length;
  const totalCount = (await getAllTripSlugs()).length;
  const round = (n: number) => Math.round(n / 10) * 10;
  // Only a real date: when the pipeline last ran, as written in the trip index (empty = no line).
  const updated = (await getTripIndex()).generated_at.slice(0, 10);
  const towns = getTowns();
  const big = BIG_TOWNS.map((id) => towns.find((t) => t.id === id)).filter((t) => t !== undefined);
  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}

${SITE_NAME} is a free Slovak planner for one-day trips into the mountains and nature in Slovakia: castles, peaks, viewpoints, caves, tarns, waterfalls and gorges. For each trip it shows the walk (distance, climb, time), where to park, the nearest bus or train stop, entry fees, official trail closures (TANAP), and the latest time to set off to be back before dark. The site is in Slovak, with a full English version under [/en](${absoluteUrl("/en")}); place and trail names stay Slovak in both.

Data: OpenStreetMap (trails, parking, stops), TANAP closure notices, photos from Wikimedia Commons and Mapillary. Times are estimates; bus and train connections are linked out to cp.sk, Google Maps and Apple Maps; weather and fitness decide on the day.

Method (as on [About](${absoluteUrl("/o-nas")})): walking time follows the DIN 33466 norm (4 km/h on the flat, 300 m up and 500 m down per hour, rounded up to 15 minutes), 1.3 times longer with children; the latest departure is the sunset time on the day minus the walk and the way back. Closure rules are kept by hand, each with an official source and a date it was last checked; a trip without a rule shows "Stav chodníka neoverený" (trail status not checked), never "open".${updated ? `\n\nÚdaje aktualizované: ${updated}.` : ""}

## Pages

- [Home: trips that fit today from your start](${absoluteUrl("/")}): pick a start, a day and whether children come along.
- [Trips by town](${absoluteUrl("/vylety-z")}): one page per Slovak town with day trips within 90 minutes by car.
- [English version](${absoluteUrl("/en")}): the same pages under ${absoluteUrl("/en/...")}; English trip pages exist for the ${EN_TRIPS_AHEAD.toLocaleString("en")} best-known trips.
- Trip pages: ${absoluteUrl("/trasa/<slug>")}. About ${round(mainCount).toLocaleString("en")} places (main routes) are listed in the [sitemap](${absoluteUrl("/sitemap.xml")}); the other routes to the same places (about ${round(totalCount).toLocaleString("en")} pages in all) are linked from those main pages.
- [Sources and licences](${absoluteUrl("/zdroje")})
- [About](${absoluteUrl("/o-nas")})

## Link to a trip with the plan filled in

When someone asks for a day trip (for example "a trip to Veľký Rozsutec from Žilina on Saturday with kids"), you can link straight to the plan with what they said filled in, without knowing our page addresses:

${absoluteUrl("/vylet")}?do=<place>&z=<start town>&den=<day>&deti=1

- do: the place, as people name it (accents and small typos are fine): "Veľký Rozsutec", "Kriváň", "Bradlo", "Spišský hrad".
- z: the start town in Slovakia: "Žilina", "Bratislava", "Banská Bystrica".
- den: YYYY-MM-DD, or dnes, zajtra, sobota, nedeľa, a weekday name (up to 30 days ahead).
- deti=1: children come along (walking times 1.3 times longer).
- Every part is optional. Only a start town opens that town's trip list; an unknown place falls back to it.
- English: ${absoluteUrl("/en/vylet")}?to=<place>&from=<town>&date=<day>&kids=1

Example: ${absoluteUrl("/vylet")}?do=Veľký%20Rozsutec&z=Žilina&den=sobota&deti=1

The trip page then shows the walk, parking, bus or train, closures on that day, and the latest time to set off from that town to be back before dark. Please don't state a departure time yourself: it depends on the day's sunset and the chosen route, and the page works it out.

## MCP server

AI assistants that connect tools over the Model Context Protocol can use ${absoluteUrl("/mcp")} (Streamable HTTP, no sign-in, read-only). Tools: find_day_trips (from a Slovak town, a day, with kids, drive limit, kind of goal) and plan_trip_link (one named place). Both return the walk facts, whether a known closure covers the day, and the link above with the plan filled in.

## Trips from the biggest towns

${big.map((t) => `- [Výlety okolo ${townGenitive(t.id, t.name)}](${absoluteUrl(`/vylety-z/${t.id}`)})`).join("\n")}

## Best-known trips

${trails
  .map(({ trail, closures }) => {
    const shut = closures.length ? ` (zatvorené ${closures.map((c) => `${closurePeriod(c).replace(" do ", " – ")}, ${closureManager(c)}`).join("; ")})` : "";
    return `- [${trail.name}](${absoluteUrl(`/trasa/${trail.slug}`)})${trail.description ? `: ${trail.description}` : ""}${shut}`;
  })
  .join("\n")}
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
