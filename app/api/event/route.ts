import { refuseOnPreview } from "@/lib/previewGuard";
import { countAppEvent, countedDetail, countEvent } from "@/lib/eventCounts";
import { fromOtherSite, overCallLimit } from "@/lib/routeGuard";
import { fromDataCentre, fromIosApp, isBot, localDay, requestAsn } from "@/lib/visitDays";

// Adds one to this month's and today's total of a counted action (lib/eventCounts.ts).
// Called by lib/analytics.ts next to the Umami event. Without the Cloudflare
// database it does nothing. Same guards as /api/visit; anything not on the
// list is dropped, so the table can't grow beyond a few dozen rows a month.

const MAX_BODY = 200;

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  const userAgent = request.headers.get("user-agent") ?? "";
  if (isBot(userAgent) || fromOtherSite(request) || fromDataCentre(await requestAsn())) return new Response(null, { status: 204 });
  // Each count is a database write: one address gets only so many a minute.
  if (await overCallLimit(request, "event")) return new Response(null, { status: 204 });

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return new Response(null, { status: 204 });
    const { name, detail: sent } = JSON.parse(raw) as { name?: unknown; detail?: unknown };
    const detail = countedDetail(name, sent);
    if (detail !== null) {
      const day = localDay(new Date());
      await countEvent(day, name as string, detail);
      // From the iPhone app: also its own counter, so the app shows apart from the website (not for the all-time visit marks).
      if (fromIosApp(userAgent) && name !== "visit_days") await countAppEvent(day, name as string);
    }
  } catch (err) {
    console.warn("[event] not counted:", err);
  }

  return new Response(null, { status: 204 });
}
