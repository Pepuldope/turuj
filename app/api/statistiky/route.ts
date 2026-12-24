import { withEdgeCache } from "@/lib/edgeCache";
import { accountStats, currentAccount } from "@/lib/auth";
import { monthlyEvents, recentDayEvents } from "@/lib/eventCounts";
import { monthlyStats } from "@/lib/visitStore";

/**
 * GET /api/statistiky -> { months, events, accounts, days }: the numbers on /statistiky.
 * Only for accounts allowed to see them (Peter 24 Dec 2026: the numbers aren't public); anyone else
 * gets 401 (signed out) or 403. The check runs before the shared cache, and the answer is private.
 * Read by that page in the browser, so the page itself stays a prebuilt file:
 * drawing it on the server for every visit runs over the free plan's CPU time.
 * null means no database (local dev). Cloudflare keeps an answer five minutes:
 * the totals read every visit row of the month, and the page already says the
 * running month fills in as it goes.
 */
const KEEP_S = 300;

export async function GET(req: Request) {
  const noStore = { "Cache-Control": "private, no-store" };
  const me = await currentAccount(req).catch(() => null);
  if (!me) return Response.json({ error: "signedout" }, { status: 401, headers: noStore });
  if (!me.stats) return Response.json({ error: "denied" }, { status: 403, headers: noStore });
  const res = await withEdgeCache(req, KEEP_S, async () => {
    const [months, events, accounts, days] = await Promise.all([monthlyStats(), monthlyEvents(), accountStats().catch(() => null), recentDayEvents(14)]);
    return Response.json({ months, events, accounts, days }, { headers: { "Cache-Control": `public, s-maxage=${KEEP_S}` } });
  }, {});
  // Kept in Cloudflare's cache for the next allowed visitor, but never in a browser or a shared cache.
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
