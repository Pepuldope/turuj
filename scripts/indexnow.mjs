// IndexNow (G2): tell Bing, Yandex and the other IndexNow engines which pages exist, right after a
// deploy. Reads the live sitemaps of https://turuj.sk and POSTs URLs to api.indexnow.org.
// Usage: node scripts/indexnow.mjs [--dry] [--state <file>]   (--dry lists the counts and sends nothing)
// The key file is public/<key>.txt and must be live at https://turuj.sk/<key>.txt before this runs.
//
// IndexNow asks for new or changed pages only, not the same list again on every deploy (we deploy
// up to 5 times a day). With --state, the script remembers what it sent: on most deploys it sends
// only URLs that weren't in the last list, and the full list at most once a week (the Monday data
// run changes nearly every trip page). Without --state (or with no saved state) it sends everything.

const HOST = "turuj.sk";
const SITE = `https://${HOST}`;
const KEY = "4dea437f29603b230815bcbcf01020e3";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const BATCH = 10000;
const dry = process.argv.includes("--dry");
const stateArg = process.argv.indexOf("--state");
const STATE = stateArg > -1 ? process.argv[stateArg + 1] : null;
const WEEK_MS = 7 * 24 * 3600 * 1000;

// 27-28 Dec 2026: three runs failed on "sitemap.xml: 403" and emailed Peter, while the runs
// around them passed. Cloudflare sometimes challenges GitHub's shared runner IPs (19 Dec: 429 on
// the site-up check). So: retry for about 3 minutes, and if our own site still refuses, warn and
// stop without sending. Nothing is lost: the saved state is untouched, so the next deploy's run
// sends every URL this one missed.
const BLOCKED = new Set([403, 429, 500, 502, 503, 504]);
async function get(url) {
  let last = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": "turuj-indexnow" } });
    } catch (e) {
      last = String(e);
    }
    if (res?.ok) return res.text();
    if (res && !BLOCKED.has(res.status)) throw new Error(`${url}: ${res.status}`);
    if (res) last = String(res.status);
    if (attempt < 4) await new Promise((r) => setTimeout(r, attempt * 20000));
  }
  console.log(`::warning title=IndexNow skipped::${url} answered ${last} four times (Cloudflare refusing GitHub's runner); nothing sent, the next deploy's run sends these URLs.`);
  process.exit(0);
}

const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));

// /sitemap.xml is an index of per-type sitemaps; a plain urlset is read directly.
const root = await get(`${SITE}/sitemap.xml`);
const sitemaps = root.includes("<sitemapindex") ? locs(root) : [`${SITE}/sitemap.xml`];
const urls = new Set();
for (const sm of sitemaps) {
  for (const u of locs(await get(sm))) if (new URL(u).host === HOST) urls.add(u);
}
const all = [...urls];

const { readFileSync, writeFileSync } = await import("node:fs");
let prev = null;
if (STATE) {
  try {
    prev = JSON.parse(readFileSync(STATE, "utf8"));
  } catch {
    prev = null; // first run or no cache: send everything
  }
}
const now = Date.now();
const full = !prev || !Array.isArray(prev.urls) || !(now - prev.fullAt < WEEK_MS);
const seen = new Set(full ? [] : prev.urls);
const send = all.filter((u) => !seen.has(u));
console.log(`${sitemaps.length} sitemap(s), ${all.length} URLs; sending ${send.length} (${full ? "full weekly list" : "new since last run"})`);
if (dry) process.exit(0);

for (let i = 0; i < send.length; i += BATCH) {
  const urlList = send.slice(i, i + BATCH);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
  });
  console.log(`batch ${i / BATCH + 1}: ${urlList.length} URLs -> ${res.status}`);
  // 200 and 202 are both accepted (202: key validation pending).
  if (res.status !== 200 && res.status !== 202) {
    console.error(await res.text());
    process.exit(1);
  }
}

if (STATE) writeFileSync(STATE, JSON.stringify({ fullAt: full ? now : prev.fullAt, urls: all }));
