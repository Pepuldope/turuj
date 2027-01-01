// The Worker's front door (wrangler.jsonc "main"), plus a cron job: every 5 minutes (wrangler.jsonc
// "triggers") it sends the walk reminders that fall due (lib/pushPlan.ts), and at 06:30 Slovak time
// it starts the "Ship batch" GitHub workflow (lib/shipTimer.ts).
// Pages built ahead (home, every trip and town
// page, the info pages) are answered here straight from the deploy's page cache, without
// starting Next.js; everything else goes to the OpenNext Worker as before.
//
// Why (load test on turuj.sk, 2026-10-29): about 1 in 8 answers was Cloudflare's "Worker exceeded
// resource limits" (error 1102). The free plan allows 10 ms of CPU per request; a ready trip page
// still cost ~12 ms through Next.js, and a freshly started Worker spent ~580 ms loading Next.js on
// its first request, whatever was asked. Here a page is one file read and a JSON parse.
//
// Only plain page loads and full page data (a tap on a link) take this path; prefetches of single
// parts (Next-Router-Segment-Prefetch), other methods, query strings and old addresses that
// redirect still go through Next.js. The weather every trip page asks for comes back from
// the edge cache the same way when it is kept there, and the review totals and trip lists are
// worked out here too (DATA_ROUTES). scripts/fast-pages.mjs writes
// the table of pages at build time.

import { withBaseHeaders } from "./lib/baseHeaders";

// Both files exist only after a build, so the type check (run before it in CI) may or may not see them.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: written by opennextjs-cloudflare build
import openNext from "./.open-next/worker.js";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: written by scripts/fast-pages.mjs
import fast from "./.open-next/fast-pages.mjs";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: written by opennextjs-cloudflare build
import { runWithCloudflareRequestContext } from "./.open-next/cloudflare/init.js";
import { GET as whoAmI } from "./app/api/auth/me/route";
import { GET as reviewTotals } from "./app/api/review/route";
import { GET as tripList } from "./app/api/vylety/route";
import { smartLinkRedirect } from "./lib/smartLinkRoute";
import { mcpEndpoint } from "./lib/mcpRoute";
import { weatherKey } from "./lib/apiKeys";
import { sessionToken } from "./lib/auth";
import { cleanup } from "./lib/cleanup";
import type { D1Like } from "./lib/d1";
import { edgeHit, edgeKey } from "./lib/edgeCache";
import { pick } from "./lib/pageEntry";
import { tripJson } from "./lib/tripJson";
import { pulledResponse } from "./lib/pulledTrips";
import pulledTrips from "./data/pulled-trips.json";
import { sendDue } from "./lib/pushPlan";
import { apnsConfig } from "./lib/apns";
import { shipTimer } from "./lib/shipTimer";
import { fromOtherSite } from "./lib/routeGuard";
import { writesAllowed } from "./lib/previewGuard";
import { readOnlyDb } from "./lib/readOnlyDb";

interface Env {
  ASSETS: { fetch(req: Request | string): Promise<Response> };
  VISITS_DB?: D1Like;
  // Secrets (set with "wrangler secret put"); both may be missing.
  SHIP_BATCH_TOKEN?: string;
  RESEND_API_KEY?: string;
  // The iPhone app's Apple push key (lib/apns.ts): weather alerts to the app wait for them.
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
}

interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

// The Workers runtime's streaming HTML editor (no type package for it here).
declare class HTMLRewriter {
  on(selector: string, handlers: { element(el: { setAttribute(name: string, value: string): void }): void }): HTMLRewriter;
  transform(res: Response): Response;
}

/**
 * English pages share the root layout, which says lang="sk"; the browser fixes it with a script,
 * but search engines read the HTML as sent (Ahrefs 2 Nov: 1,880 hreflang/lang mismatches). So the
 * Worker says "en" in the HTML itself.
 */
const isEnglish = (path: string) => path === "/en" || path.startsWith("/en/");
// The deployed page's tag carries other attributes first (<html data-dpl-id="…" lang="sk" …>).
const SK_HTML = /(<html\b[^>]*?) lang="sk"/;

interface FastPages {
  buildId: string;
  routes: [string, string][];
  headers: [string, [string, string][]][];
  redirectHosts: string[];
}


const table = fast as FastPages;
const routes = table.routes.map(([re, dir]) => [new RegExp(re), dir] as const);
const pageHeaders = table.headers.map(([re, hs]) => [new RegExp(re), hs] as const);
const VARY = "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Next-Url";

/** The page's file in the deploy's page cache, or null when this request isn't one for the fast path. */
function pageFile(req: Request, url: URL): string | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (table.redirectHosts.includes(url.hostname)) return null;
  // Any query string is fine (outside review A8, 6 Dec 2026): our own share links (?den=…), Facebook's
  // fbclid and utm_* tags used to send the page through Next.js, over the 10 ms CPU limit. Built pages
  // never read the query on the server (no middleware; the plan is applied in the browser).
  if (req.headers.has("Next-Router-Segment-Prefetch") || req.headers.has("Next-Router-Prefetch")) return null;
  const path = url.pathname;
  if (path !== "/" && path.endsWith("/")) return null;
  const route = routes.find(([re]) => re.test(path));
  if (!route) return null;
  let name: string;
  try {
    // Segment by segment, and no segment may decode to a slash, a dot path or a query: otherwise
    // "/trasa/zzz%2F..%2Fkrivan" matched the trip pattern and served Kriváň (outside review A24).
    const parts = (path === "/" ? "/index" : path).split("/").map(decodeURIComponent);
    if (parts.slice(1).some((p) => p === "" || p === "." || p === ".." || /[/\\?#]/.test(p))) return null;
    name = parts.join("/");
  } catch {
    return null;
  }
  return `http://assets.local/cdn-cgi/_next_cache/${table.buildId}/route-cache/APP_PAGE/${route[1]}/$${name}.cache`;
}

/** The edge-cache key of a built page's HTML: the deploy's build id is part of it, so a new deploy never serves an old page. */
function pageKey(url: URL): Request {
  return new Request(`https://${url.hostname}/__page/${table.buildId}${url.pathname}`, { method: "GET" });
}

/** Holds the page's own Cache-Control while the copy in the edge cache carries a long one. */
const OWN_CC = "x-turuj-cc";
/** A day: the build id in the key retires every copy on the next deploy anyway. */
const PAGE_KEEP_S = 86400;

/**
 * Built pages' HTML from Cloudflare's edge cache, else from the deploy's page cache (and kept).
 * Why (29 Nov 2026): OAI-SearchBot, ChatGPT's search crawler, made 60% of all requests in a week and
 * got ~3,000 "503 exceeded CPU" answers a day, most on the home page; a kept copy costs no parse.
 * Only plain HTML loads: the RSC data a tap fetches varies by headers and stays on the fast path.
 */
/**
 * A page built ahead is the same until the next deploy: its tag is the build id, and a browser that already
 * has this build's copy gets "304 Not Modified" instead of the whole page again (outside review A57, 6 Dec 2026).
 */
async function cachedFastPage(req: Request, env: Env, ctx: Ctx): Promise<Response | null> {
  const res = await cachedFastPageBody(req, env, ctx);
  if (!res || res.status !== 200) return res;
  const tag = `W/"${table.buildId}-${req.headers.get("RSC") === "1" ? "r" : "h"}"`;
  const asked = req.headers.get("If-None-Match");
  if (asked && asked.split(",").some((t) => t.trim() === tag)) {
    await res.body?.cancel();
    const headers = new Headers(res.headers);
    headers.delete("Content-Length");
    headers.set("ETag", tag);
    return new Response(null, { status: 304, headers });
  }
  const out = new Response(res.body, res);
  out.headers.set("ETag", tag);
  return out;
}

async function cachedFastPageBody(req: Request, env: Env, ctx: Ctx): Promise<Response | null> {
  const url = new URL(req.url);
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const plain = cache && req.headers.get("RSC") !== "1" && pageFile(req, url) !== null;
  if (!plain) return fastPage(req, env);
  const key = pageKey(url);
  try {
    const hit = await cache.match(key);
    if (hit) {
      const headers = new Headers(hit.headers);
      const own = headers.get(OWN_CC);
      headers.delete(OWN_CC);
      if (own) headers.set("Cache-Control", own);
      else headers.delete("Cache-Control");
      headers.set("Vary", VARY);
      headers.set("x-turuj-fast", "edge");
      return new Response(hit.body, { status: hit.status, headers });
    }
  } catch {
    // A cache hiccup must not cost the page.
  }
  const res = await fastPage(req, env);
  if (!res) return null;
  const kept = new Headers(res.headers);
  const own = kept.get("Cache-Control");
  if (own) kept.set(OWN_CC, own);
  kept.set("Cache-Control", `public, max-age=${PAGE_KEEP_S}`);
  kept.delete("Set-Cookie");
  // The key has no RSC headers to vary on; the answer gets its Vary back on a hit.
  kept.delete("Vary");
  const [mine, theirs] = res.body ? res.body.tee() : [null, null];
  ctx.waitUntil(cache.put(key, new Response(theirs, { status: res.status, headers: kept })).catch(() => undefined));
  return new Response(mine, { status: res.status, headers: res.headers });
}

async function fastPage(req: Request, env: Env): Promise<Response | null> {
  const url = new URL(req.url);
  const file = pageFile(req, url);
  if (!file) return null;
  const res = await env.ASSETS.fetch(file);
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  const rsc = req.headers.get("RSC") === "1";
  const entry = pick(await res.text(), rsc ? "rsc" : "html");
  let body = rsc ? entry.rsc : entry.html;
  if (entry.type !== "app" || (entry.meta?.status ?? 200) !== 200 || typeof body !== "string") return null;
  if (!rsc && isEnglish(url.pathname)) body = body.replace(SK_HTML, '$1 lang="en"');
  const headers = new Headers({ "Content-Type": rsc ? "text/x-component" : "text/html; charset=utf-8", Vary: VARY });
  for (const [re, hs] of pageHeaders) if (re.test(url.pathname)) for (const [k, v] of hs) headers.set(k, v);
  const stale = entry.meta?.headers?.["x-nextjs-stale-time"];
  if (stale) headers.set("x-nextjs-stale-time", stale);
  headers.set("x-turuj-fast", "1");
  return new Response(body, { headers });
}

/**
 * Two read-only data answers every visit asks for, run here without Next.js: the review totals
 * on each trip page and a town's trip list. Plain functions of the request and the database
 * (the 29 Oct preview test: with pages fast, these were the answers still hitting error 1102).
 */
const DATA_ROUTES: Record<string, (req: Request) => Promise<Response>> = {
  "/api/review": reviewTotals,
  "/api/vylety": tripList,
  // The smart link (lib/smartLink.ts): a redirect worked out from a small names file, no Next.js start.
  "/vylet": (req) => smartLinkRedirect(req, "sk"),
  "/en/vylet": (req) => smartLinkRedirect(req, "en"),
  // Every page asks who is signed in (T1, 2026-11-08: it answered 503 under load). Without a session
  // cookie the answer is "nobody" and costs no database call, and no Next.js start (see fetch below).
  "/api/auth/me": whoAmI,
};

/** Every trip page asks for the weather; a kept answer goes back without Next.js, a miss goes to the route. */
const KEPT_ANSWERS: Record<string, (q: URLSearchParams) => Record<string, string> | null> = {
  "/api/weather": weatherKey,
};

async function keptAnswer(req: Request): Promise<Response | null> {
  if (req.method !== "GET" || fromOtherSite(req)) return null;
  const url = new URL(req.url);
  const params = KEPT_ANSWERS[url.pathname]?.(url.searchParams);
  return params ? edgeHit(edgeKey(req, params)) : null;
}

const worker = {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    // A preview shares the live database: it may read it, never change it (outside review A26).
    if (env.VISITS_DB && !writesAllowed(new URL(req.url).host)) env = { ...env, VISITS_DB: readOnlyDb(env.VISITS_DB) };
    return withBaseHeaders(await answer(req, env, ctx));
  },
  async scheduled(event: unknown, env: Env, ctx: Ctx) {
    await cron(event, env, ctx);
  },
};

async function answer(req: Request, env: Env, ctx: Ctx): Promise<Response> {
  // First of all: a trip listed in data/pulled-trips.json gets the "taken down" notice, even
  // though its page is built ahead (lib/pulledTrips.ts).
  const pulled = pulledResponse(req, pulledTrips);
  if (pulled) return pulled;
  // A trip's own file comes from D1 (lib/tripJson.ts), not from a static file: the deploy is
  // under Cloudflare's 20,000-file limit only without them. Nothing in D1: the assets answer (or 404).
  if ((req.method === "GET" || req.method === "HEAD") && new URL(req.url).pathname.startsWith("/data/trips/")) {
    // A branch preview (*.workers.dev) keeps the trips its data changed as static files (preview.yml):
    // those win over the live database's older copy. The live site has none, so it goes straight to D1.
    if (new URL(req.url).hostname.endsWith(".workers.dev")) {
      const own = await env.ASSETS.fetch(req);
      if (own.ok) return own;
    }
    try {
      const res = await tripJson(req, env.VISITS_DB, ctx);
      if (res) return res;
    } catch (err) {
      console.warn("[trip-json] fell back to the assets:", err);
    }
    return env.ASSETS.fetch(req);
  }
  try {
    // HEAD (link previews) is answered as the GET it stands for, without the body.
    const asGet = req.method === "HEAD" ? new Request(req.url, { method: "GET", headers: req.headers }) : req;
    const page = (await cachedFastPage(asGet, env, ctx)) ?? (await keptAnswer(req));
    if (page) return req.method === "HEAD" ? new Response(null, { status: page.status, headers: page.headers }) : page;
  } catch (err) {
    // Anything odd in the fast path: Next.js answers as before.
    console.warn("[fast] fell back to Next.js:", err);
  }
  // The MCP server for AI assistants (lib/mcp.ts): POST, so it never takes the page fast path above.
  if (new URL(req.url).pathname === "/mcp") return runWithCloudflareRequestContext(req, env, ctx, () => mcpEndpoint(req));
  const route = req.method === "GET" ? DATA_ROUTES[new URL(req.url).pathname] : undefined;
  if (route) {
    if (new URL(req.url).pathname === "/api/auth/me" && !sessionToken(req)) return route(req);
    return runWithCloudflareRequestContext(req, env, ctx, () => route(req));
  }
  const res: Response = await openNext.fetch(req, env, ctx);
  if (!isEnglish(new URL(req.url).pathname) || !res.headers.get("Content-Type")?.startsWith("text/html")) return res;
  return new HTMLRewriter().on("html", { element: (el) => el.setAttribute("lang", "en") }).transform(res);
}

async function cron(event: unknown, env: Env, ctx: Ctx) {
  const at = (event as { scheduledTime?: number })?.scheduledTime ?? Date.now();
  // Once a day (the run at 06:30 Slovak time): start the Ship batch workflow on GitHub.
  ctx.waitUntil(
    shipTimer(at, env).then(
      (r) => (r === "started" || r === "failed") && console.log(`[ship] Ship batch workflow: ${r}`),
      (err) => console.warn("[ship] timer failed:", err)
    )
  );
  if (!env.VISITS_DB) return;
  // Once an hour (the run at :00): old email codes, sessions and messages (lib/cleanup.ts).
  if (new Date(at).getUTCMinutes() < 5) {
    const db = env.VISITS_DB;
    ctx.waitUntil(cleanup(db, at).then((n) => n > 0 && console.log(`[cleanup] removed ${n} rows`), (err) => console.warn("[cleanup] failed:", err)));
  }
  ctx.waitUntil(
    sendDue(env.VISITS_DB, Date.now(), apnsConfig(env)).then(
      (r) => r.sent + r.dropped > 0 && console.log(`[push] sent ${r.sent}, dropped ${r.dropped}`),
      (err) => console.warn("[push] cron failed:", err)
    )
  );
}

export default worker;
