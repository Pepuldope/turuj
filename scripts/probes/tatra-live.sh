#!/usr/bin/env bash
# Live check after PR 452 (Tatra routes on marked trails) in a real browser: GitHub's IPs get a challenge for curl.
set -u
npm i --no-save --silent playwright >/dev/null 2>&1
npx playwright install --with-deps chromium >/dev/null 2>&1
cat > probe-live.mjs <<'JS'
import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" });
await ctx.route(/umami/, (r) => r.fulfill({ status: 204, body: "" }));
const p = await ctx.newPage();
for (const path of ["/trasa/hruba-kopa", "/trasa/siva-kopa", "/en/trasa/siva-kopa", "/trasa/sivy-vrch", "/trasa/kvetnicove-pleso-vysne-hagy",
  "/trasa/ostry-rohac", "/trasa/velke-hincovo-pleso", "/trasa/velke-rohacske-pleso", "/trasa/kmetov-vodopad", "/trasa/demanovska-ladova-jaskyna"]) {
  const res = await p.goto("https://turuj.sk" + path + "?nepocitat=1", { waitUntil: "domcontentloaded" }).catch((e) => null);
  await p.waitForTimeout(2500);
  const h1 = await p.locator("h1").first().textContent().catch(() => "");
  console.log(`LIVE ${path} ${res ? res.status() : "ERR"} | ${(await p.title()).slice(0, 70)} | h1: ${(h1 || "").trim().slice(0, 60)}`);
}
await b.close();
JS
node probe-live.mjs
