import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/lib/d1";
import { personScope, takeOne } from "@/lib/dayBudget";

// The routing APIs spend the free OpenRouteService quota (2,000 routes a day),
// so a script asking for random places could use it up for everyone. Two cheap
// guards: other sites' pages may not call them, and one visitor may ask for
// only so many new routes a minute (Cloudflare's free rate limiter, bound as
// ROUTE_LIMIT in wrangler.jsonc). Answers already in the edge cache cost nothing
// and are not counted.

interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

/** Wait this long after hitting the limit (the limiter counts per minute). */
const LIMIT_RETRY_S = 60;

/**
 * A request from another site's page (the browser says so); scripts and our own pages pass. Browsers
 * without Sec-Fetch-Site (older Safari) still send Origin on a POST: a foreign one counts too
 * (outside review A48, 6 Dec 2026).
 */
export function fromOtherSite(req: Request): boolean {
  const site = req.headers.get("Sec-Fetch-Site");
  if (site !== null) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("Origin");
  if (!origin || origin === "null") return origin === "null";
  try {
    return new URL(origin).host !== new URL(req.url).host;
  } catch {
    return true;
  }
}

/**
 * Sign-in forms post JSON, which another site's plain HTML form can't send without the browser asking
 * first; anything else is refused (A48: login CSRF).
 */
export function notJson(req: Request): boolean {
  return !(req.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json");
}

type Binding = "ROUTE_LIMIT" | "COUNT_LIMIT" | "READ_LIMIT" | "WRITE_CEILING";

/**
 * The visitor's address as a limiter key: IPv4 as it is, IPv6 cut to its /64, the block one home or
 * phone gets. A full IPv6 address gave one visitor unlimited keys (outside review A4, 6 Dec 2026).
 */
export function clientKey(ip: string | null): string {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

async function limiter(binding: Binding): Promise<RateLimiter | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return ((env as unknown as Record<string, unknown>)[binding] as RateLimiter | undefined) ?? null;
  } catch {
    return null;
  }
}

async function overLimit(req: Request, binding: Binding, prefix: string): Promise<boolean> {
  const rl = await limiter(binding);
  if (!rl) return false;
  const ip = clientKey(req.headers.get("CF-Connecting-IP"));
  try {
    const { success } = await rl.limit({ key: `${prefix}${ip}` });
    return !success;
  } catch {
    // The limiter being down must not cost the route.
    return false;
  }
}

/** A 429 answer when this visitor asked for too many new routes this minute, else null. */
export async function overRouteLimit(req: Request): Promise<Response | null> {
  if (!(await overLimit(req, "ROUTE_LIMIT", "")) && !(await overRouteDay(req))) return null;
  return Response.json({ error: "Príliš veľa trás naraz, skúste o chvíľu." }, { status: 429, headers: { "Retry-After": String(LIMIT_RETRY_S) } });
}

/**
 * New routes one visitor (address, or IPv6 /64) may ask for in a UTC day. The minute limit alone let one
 * script spend the site's 1,800 daily router calls in 45 minutes (outside review A27, 6 Dec 2026); now it
 * takes six addresses all day. A whole class behind one school address still fits: answers already in the
 * edge cache are never counted.
 */
export const ROUTES_A_DAY = 300;

async function overRouteDay(req: Request): Promise<boolean> {
  return overDay(req, "ors", ROUTES_A_DAY);
}

/**
 * Counts one costly call for this visitor today; true past `cap`. Past the cap nothing more is written
 * (lib/dayBudget.ts takeOne), so a refused call costs no database write. A failing count never costs the call.
 */
async function overDay(req: Request, what: string, cap: number): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    return !(await takeOne(db, await personScope(db, what, clientKey(req.headers.get("CF-Connecting-IP"))), cap));
  } catch {
    return false;
  }
}

/**
 * The usage counters and saved reviews (each a database write) and new trip lists (each reads the
 * whole trip table) get a limit of their own (COUNT_LIMIT, 60 a minute per address, kept per
 * `use`): loose enough for a whole class behind one school address (a repeat visit the same day
 * writes nothing, a class shares its town's list), tight enough that one script can't spend the
 * day's free database writes or reads.
 */
export async function overCallLimit(req: Request, use: "visit" | "event" | "review" | "vylety" | "feedback" | "push" | "auth"): Promise<boolean> {
  if (await overLimit(req, "COUNT_LIMIT", `${use}:`)) return true;
  return ANON_WRITES.includes(use) && (await overCeiling(use === "push" ? "push-writes" : "anon-writes"));
}

/** The uses that write a row without a signed-in account. */
const ANON_WRITES: string[] = ["visit", "event", "review", "feedback", "push"];

/**
 * One ceiling over all anonymous writes together (WRITE_CEILING, one key for everybody): each use had
 * its own 60 a minute, so one address could write about 300 rows a minute and many addresses had no
 * limit at all (outside review A4). Normal traffic writes about 600 rows a day. Reminders have a ceiling of
 * their own (outside review, Dec 2026: one address sending counters filled the shared one, and reminders
 * stopped for everyone).
 */
async function overCeiling(key: string): Promise<boolean> {
  const rl = await limiter("WRITE_CEILING");
  if (!rl) return false;
  try {
    return !(await rl.limit({ key })).success;
  } catch {
    return false;
  }
}

/** A signed-in account's own per-minute limit (sync), whatever address it comes from. */
export async function overAccountLimit(accountId: string, use: "sync"): Promise<boolean> {
  const rl = await limiter("COUNT_LIMIT");
  if (!rl) return false;
  try {
    return !(await rl.limit({ key: `${use}:account:${accountId}` })).success;
  } catch {
    return false;
  }
}

/**
 * New weather and review-totals answers (a call out or a small database read; repeats come from
 * the edge cache and aren't counted) get a looser one (READ_LIMIT, 300 a minute per address,
 * kept per `use`). The load test (2026-10-27) had 100 people on one school address open different
 * trips: at 60 a minute most of them saw no weather.
 */
export async function overReadLimit(req: Request, use: "weather" | "reviews"): Promise<boolean> {
  if (await overLimit(req, "READ_LIMIT", `${use}:`)) return true;
  return use === "weather" && (await overDay(req, "met", FORECASTS_A_DAY));
}

/** New forecasts (calls to MET Norway in our name) one visitor may cause in a UTC day (A28). */
export const FORECASTS_A_DAY = 600;

export const TOO_MANY = () =>
  Response.json({ error: "Príliš veľa požiadaviek naraz, skúste o chvíľu." }, { status: 429, headers: { "Retry-After": String(LIMIT_RETRY_S) } });

export const OTHER_SITE = () => Response.json({ error: "only for turuj pages" }, { status: 403 });

/** The body says it is longer than `max` bytes: refused before reading it (outside review A53, 6 Dec 2026). */
export function declaredTooBig(req: Request, max: number): boolean {
  const n = Number(req.headers.get("Content-Length"));
  return Number.isFinite(n) && n > max;
}
