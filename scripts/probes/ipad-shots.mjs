// iPad App Store screenshots (27 Dec 2026): the site at iPad Pro 13" size (1032 x 1376 CSS px, 2x), summer header.
// Run by scripts/probes/ipad-shots.sh on the probe runner (full network for map tiles). Output: probe-out/ipad/*.png
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const BASE = "http://127.0.0.1:3999";
const OUT = "probe-out/ipad";
mkdirSync(OUT, { recursive: true });
const ZV = { lat: 48.5762, lon: 19.1371, label: "Zvolen" };
const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const SAVED = [{ slug: "sitno", name: "Sitno", date: day, time: "08:00", start: ZV, driveMin: 44, hikeMin: 135, withKids: false,
  sun: { lat: 48.4, lon: 18.88 }, stops: [], savedAt: new Date().toISOString(), offline: "ok" }];
const POS = { latitude: 48.405276, longitude: 18.860213 };
const UA = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: UA, locale: "sk-SK", timezoneId: "Europe/Bratislava", geolocation: POS, permissions: ["geolocation"] });
await ctx.addInitScript(([zv, saved]) => {
  localStorage.setItem("turuj-start", JSON.stringify(zv));
  localStorage.setItem("turuj-saved-trips", JSON.stringify(saved));
}, [ZV, SAVED]);
const clean = (p) => p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
async function shot(name, path, act) {
  const p = await ctx.newPage();
  try {
    const s = await ctx.newCDPSession(p);
    await s.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 24, bottom: 20 } }).catch(() => {});
    await p.goto(BASE + path, { waitUntil: "networkidle", timeout: 180000 }).catch((e) => console.log(name, e.message));
    await p.waitForTimeout(5000);
    if (act) await act(p);
    await clean(p);
    await p.screenshot({ path: `${OUT}/${name}.png` });
    console.log("shot", name);
  } catch (e) { console.log("FAIL", name, e.message); }
  await p.close();
}
await shot("1-home", "/");
await shot("2-trip", "/trasa/sitno");
await shot("3-trail", "/ulozene?na-trase=sitno", async (p) => p.waitForTimeout(4000));
await shot("4-map", "/", async (p) => {
  const m = p.locator(".maplibregl-map").first();
  if (await m.count()) { await m.scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, -260)); await p.waitForTimeout(5000); }
});
await shot("5-route", "/trasa/sitno#krok-1", async (p) => p.waitForTimeout(3000));
await shot("6-kedy", "/trasa/sitno#krok-4", async (p) => p.waitForTimeout(3000));
await shot("5b-saved", "/ulozene");
await b.close();
