// A trip's own file, /data/trips/<slug>.json, answered from the trip_json table in D1 (loaded by
// pipeline/db.py) instead of a static asset: Cloudflare's free plan allows 20,000 static files per
// deploy and these were 6,500 of them (C198). scripts/prune-trip-assets.mjs drops the files from the
// deploy once the table is loaded. The same address and the same bytes, so the pages, the offline
// saved-trip cache and everything else read it as before.
//
// Runs in worker.ts before Next.js (starting it costs ~580 ms of the free plan's 10 ms CPU). One
// request reads one row by primary key; a kept copy in the edge cache serves repeats with no row read.
import type { D1Like } from "@/lib/d1";
import { edgeHit, edgeKey, edgePut } from "@/lib/edgeCache";

/** Only these answers are made here: a trip's file. index.json and list.json stay static files. */
const SLUG = /^\/data\/trips\/([a-z0-9-]+)\.json$/;
const NOT_TRIPS = new Set(["index", "list"]);
const KEEP_S = 3600; // the data changes weekly
// What the static file got from Cloudflare's assets: re-checked on every visit (public/_headers).
const CLIENT_CACHE = "public, max-age=0, must-revalidate";
const TYPE = "application/json; charset=utf-8";

/** The slug of a trip's file address ("/data/trips/<slug>.json"), else null. */
export function slugOfPath(pathname: string): string | null {
  const slug = SLUG.exec(pathname)?.[1];
  return slug && !NOT_TRIPS.has(slug) ? slug : null;
}

/** The slug when this is a request for a trip's file the table can answer, else null. */
export function tripSlug(req: Request, pathname: string): string | null {
  return req.method === "GET" || req.method === "HEAD" ? slugOfPath(pathname) : null;
}

/** The file's text from the table, or null when the row is missing, still being written, or the database fails. */
export async function tripBody(db: D1Like | null | undefined, slug: string): Promise<string | null> {
  return (await tripRow(db, slug))?.body ?? null;
}

async function tripRow(db: D1Like | null | undefined, slug: string): Promise<{ body: string; hash?: string } | null> {
  if (!db) return null;
  try {
    // hash '' marks a body the loader is still writing in pieces: not served.
    const row = await db.prepare("SELECT body, hash FROM trip_json WHERE slug = ?1 AND hash <> ''").bind(slug).first<{ body: string; hash?: string }>();
    return row ?? null;
  } catch {
    return null;
  }
}

// The kept copy carries the row's hash here, so a hit can answer with the same tag.
const TAG_HEADER = "X-Turuj-Hash";

/**
 * With must-revalidate, a browser asks again on every visit: the row's hash is the file's tag, so a browser
 * that already has these bytes gets "304 Not Modified" (outside review, Dec 2026: the file came whole each time).
 */
function answer(req: Request, body: string, hash: string | null | undefined): Response {
  const headers = new Headers({ "Content-Type": TYPE, "Cache-Control": CLIENT_CACHE });
  if (!hash) return new Response(req.method === "HEAD" ? null : body, { headers });
  const tag = `W/"${hash}"`;
  headers.set("ETag", tag);
  const asked = req.headers.get("If-None-Match");
  if (asked && asked.split(",").some((t) => t.trim() === tag)) return new Response(null, { status: 304, headers });
  return new Response(req.method === "HEAD" ? null : body, { headers });
}

/** The answer for a trip's file, or null to let the static assets answer (no database, no row, not a trip file). */
export async function tripJson(
  req: Request,
  db: D1Like | null | undefined,
  ctx: { waitUntil(p: Promise<unknown>): void }
): Promise<Response | null> {
  const slug = tripSlug(req, new URL(req.url).pathname);
  if (!slug) return null;
  const key = edgeKey(req, {});
  const hit = await edgeHit(key);
  if (hit) return answer(req, await hit.text(), hit.headers.get(TAG_HEADER));
  const row = await tripRow(db, slug);
  if (row === null) return null;
  const kept = new Headers({ "Content-Type": TYPE, "Cache-Control": `public, max-age=${KEEP_S}` });
  if (row.hash) kept.set(TAG_HEADER, row.hash);
  ctx.waitUntil(edgePut(key, new Response(row.body, { headers: kept })));
  return answer(req, row.body, row.hash);
}
