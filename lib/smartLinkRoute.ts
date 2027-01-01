import { isoDate } from "@/lib/days";
import { readPublicJson } from "@/lib/tripFiles";
import { getTowns } from "@/lib/trips";
import { readSmartLink, smartLinkTarget, type LinkTrip } from "@/lib/smartLink";

type Row = [slug: string, name: string, rank: number, ...alt: string[]];

let names: Promise<LinkTrip[]> | null = null;
/** The trip names (scripts/link-names.mjs), read once per server instance. */
export function tripNames(): Promise<LinkTrip[]> {
  names ??= readPublicJson<{ trips: Row[] }>("data/link-names.json").then((f) => {
    if (!f) names = null; // try again next time
    return (f?.trips ?? []).map(([slug, name, rank, ...alt]) => ({ slug, name, rank, alt }));
  });
  return names;
}

/** GET /vylet?do=…&z=…&den=…&deti=1 (and /en/vylet?to=…&from=…&date=…&kids=1): a redirect to the page that answers it. */
export async function smartLinkRedirect(req: Request, lang: "sk" | "en"): Promise<Response> {
  const ask = readSmartLink(new URL(req.url).search);
  const today = isoDate(new Date());
  const target = smartLinkTarget(ask, await tripNames(), getTowns(), today, lang);
  // 302, not 301: the same link may mean another day tomorrow ("zajtra") and a better match after a data rebuild.
  // The names file is read once per server instance, so a redirect costs a millisecond or two of CPU.
  return new Response(null, { status: 302, headers: { Location: new URL(target, req.url).toString(), "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
