import { withEdgeCache } from "@/lib/edgeCache";
import { TOO_MANY, overCallLimit } from "@/lib/routeGuard";
import { getTripLive } from "@/lib/tripDb";

/**
 * GET /api/vylety/<slug> -> one trip with its walk, parking, stops and places
 * (the shape of public/data/trips/<slug>.json), from the database or the files.
 */

const HOUR_S = 3600;

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  // Outside review A64: no page of the site calls this, so made-up slugs get a 404 without a database
  // read, and new answers share the list's per-address limit.
  if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(slug)) return Response.json({ error: "Výlet sa nenašiel." }, { status: 404 });
  // Cloudflare keeps each answer an hour, so repeat asks read no database rows.
  return withEdgeCache(req, HOUR_S, async () => {
    if (await overCallLimit(req, "vylety")) return TOO_MANY();
    const { trip, source } = await getTripLive(slug);
    if (!trip) return Response.json({ error: "Výlet sa nenašiel." }, { status: 404, headers: { "X-Zdroj": source } });
    return Response.json(
      { zdroj: source, trip },
      { headers: { "Cache-Control": `public, s-maxage=${HOUR_S}, stale-while-revalidate=${HOUR_S}`, "X-Zdroj": source } }
    );
  }, {});
}
