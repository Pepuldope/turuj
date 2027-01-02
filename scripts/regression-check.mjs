// Regression check (Peter, 23 Dec 2026): every clear bug Peter has reported on a preview or the live site
// becomes a check here, so the same mistake can't come back unnoticed on another page or in a later change.
// The full list, with his words and the date, is docs/regressions.md; matters of taste are a checklist in
// docs/taste-checklist.md (a browser can't judge "too cramped"). Runs against a running site:
//
//   node scripts/regression-check.mjs https://<preview>.workers.dev   (preview.yml does this)
//   node scripts/regression-check.mjs http://localhost:3000
//   node scripts/regression-check.mjs http://localhost:3000 R05 R08   (only these checks)
//
// Writes regression-check/report.md and a screenshot per failing check; exits 1 when a check fails.
// preview.yml turns a failure into a yellow warning + run summary (no failed run, so no email to Peter):
// a thread reads the summary and fixes every red row before showing Peter the preview.
//
// Adding a check: give it the next free id, Peter's words and the date in `said`, and add the same row to
// docs/regressions.md. When Peter changes his mind, the newest comment wins: retire the old check
// (`retired: "<date>, why"`) instead of bending it.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const ONLY = process.argv.slice(3);
const OUT = "regression-check";
mkdirSync(OUT, { recursive: true });

// Kamzík: several routes, car parks and stops near Bratislava. Poprad: a town page with long rows.
const TRIP = "kamzik";
const TOWN = "poprad";
const LONG = "Vyhliadková veža na Veľkej Javorine nad Starou Turou a Myjavou cez Lubinu";
const BA = { lat: 48.1486, lon: 17.1077, label: "Bratislava" };

const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1366, height: 860, isMobile: false, hasTouch: false };
const IPAD_LANDSCAPE = { width: 1180, height: 820, isMobile: true, hasTouch: true };

const browser = await chromium.launch();

/** A fresh visitor (no service worker, Slovak) with the given screen; `storage` goes into localStorage first. */
async function open(path, { vp = PHONE, storage = { "turuj-start": BA }, wait = 2500 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    serviceWorkers: "block",
    locale: "sk-SK",
  });
  // Tests never land in the visit counts (live-browser-check.md): answer Umami locally.
  await ctx.route(/umami/, (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript((s) => {
    try {
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // Storage blocked: the page starts empty.
    }
  }, storage);
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => logs.push({ type: m.type(), text: m.text() }));
  page.on("pageerror", (e) => logs.push({ type: "error", text: String(e) }));
  await page.goto(BASE + path, { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(wait);
  return { page, ctx, logs, close: () => ctx.close() };
}

/** Runs in the page: is this element on the screen for a person (not hidden, folded or see-through)? */
const SHOWN = `(el) => {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  for (let e = el; e; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    if (e !== el && e.getAttribute("aria-hidden") === "true") return false;
    if (e.tagName === "DETAILS" && !e.open && !el.closest("summary")) return false;
  }
  return r.bottom > 0 && r.right > 0 && r.top < innerHeight * 3 && r.left < innerWidth;
}`;
const label = `(el) => "<" + el.tagName.toLowerCase() + "> \\"" + (el.getAttribute("aria-label") || el.textContent || el.placeholder || "").trim().replace(/\\s+/g, " ").slice(0, 40) + "\\""`;

/** The visible button whose text starts with `text` (several copies exist for phone and computer layouts). */
async function clickText(page, re) {
  const loc = page.locator("button, a").filter({ hasText: re });
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    if (await loc.nth(i).isVisible()) {
      await loc.nth(i).click();
      return true;
    }
  }
  return false;
}
const hash = (page) => page.evaluate(() => location.hash);
const planPage = (page) => page.evaluate(() => document.documentElement.getAttribute("data-plan-page"));

/**
 * Each check returns { ok, detail } (detail says what was found). `soft` checks measure one of Peter's
 * layout rules that has exceptions: a miss is reported, a person looks.
 */
const CHECKS = [
  {
    id: "R01",
    said: "8 Nov 2026 (C118): tapping the search bar on the phone zooms the site in, which spoils the rest of the visit.",
    title: "Every text field on a phone is at least 16 px (iPhone zooms into smaller ones)",
    async run() {
      const bad = [];
      for (const path of ["/", `/trasa/${TRIP}`, `/trasa/${TRIP}#krok-1`, `/trasa/${TRIP}/cesty`, "/ulozene", `/vylety-z/${TOWN}`]) {
        const v = await open(path);
        const found = await v.page.evaluate(`(() => { const shown = ${SHOWN}; const label = ${label};
          return [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]), select, textarea")]
            .filter((el) => getComputedStyle(el).display !== "none")
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
            .map((el) => label(el) + " " + getComputedStyle(el).fontSize); })()`);
        found.forEach((f) => bad.push(`${path}: ${f}`));
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.slice(0, 8).join("; ") : "all fields 16 px or more" };
    },
  },
  {
    id: "R02",
    said: "8 Nov 2026 (C101): the trip search placeholder \"Hľadať výlet alebo pohorie\" was cut off at 360 and 390 px.",
    title: "Search placeholders fit their box on small phones",
    async run() {
      const bad = [];
      // 360 and 390 px are what Peter reported; 320 px (the first iPhone SE) is the layout check's job.
      for (const width of [360, 390]) {
        const v = await open("/", { vp: { ...PHONE, width } });
        const found = await v.page.evaluate(`(() => { const shown = ${SHOWN};
          const c = document.createElement("canvas").getContext("2d");
          return [...document.querySelectorAll("input[placeholder]")].filter(shown).map((el) => {
            const s = getComputedStyle(el); c.font = s.font;
            const need = c.measureText(el.placeholder).width;
            const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
            return need > room + 1 ? "\\"" + el.placeholder + "\\" needs " + Math.round(need) + " px, has " + Math.round(room) : null;
          }).filter(Boolean); })()`);
        found.forEach((f) => bad.push(`${width} px: ${f}`));
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "placeholders fit at 360 and 390 px" };
    },
  },
  {
    id: "R03",
    said: "10 Dec 2026 (C278): \"I can't swipe left to go back on the webpage.\"",
    title: "Computers: nothing blocks the sideways swipe back (no overscroll-behavior-x none/contain on the page or its columns)",
    async run() {
      const bad = [];
      for (const path of ["/", `/trasa/${TRIP}`, `/trasa/${TRIP}#krok-1`, `/trasa/${TRIP}/cesty`]) {
        const v = await open(path, { vp: DESKTOP });
        const found = await v.page.evaluate(`(() => { const label = ${label};
          const big = (el) => el.getBoundingClientRect().height > innerHeight * 0.5;
          return [document.documentElement, document.body, ...document.querySelectorAll("body *")]
            .filter((el) => el === document.documentElement || el === document.body || (["auto", "scroll"].includes(getComputedStyle(el).overflowY) && big(el)))
            .filter((el) => !el.closest(".maplibregl-map"))
            .filter((el) => ["none", "contain"].includes(getComputedStyle(el).overscrollBehaviorX))
            .map(label); })()`);
        found.forEach((f) => bad.push(`${path}: ${f}`));
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.slice(0, 6).join("; ") : "swipe back is free on home, trip, steps and compare" };
    },
  },
  {
    id: "R04",
    said: "1 Dec 2026 (C260): iPad landscape: the left panel wobbled sideways and rubber-banded though nothing is there.",
    title: "iPad landscape: no panel can be dragged sideways",
    async run() {
      const bad = [];
      for (const path of ["/", `/trasa/${TRIP}`, `/trasa/${TRIP}#krok-1`, `/trasa/${TRIP}/cesty`]) {
        const v = await open(path, { vp: IPAD_LANDSCAPE });
        const found = await v.page.evaluate(`(() => { const label = ${label}; const shown = ${SHOWN};
          const out = [];
          const root = document.documentElement;
          if (root.scrollWidth > root.clientWidth + 1) out.push("page is " + root.scrollWidth + " px wide on " + root.clientWidth);
          for (const el of document.querySelectorAll("body *")) {
            if (el.closest(".maplibregl-map") || !shown(el)) continue;
            const s = getComputedStyle(el);
            // Tall panels only: photo and place rows scroll sideways on purpose.
            if (!["auto", "scroll"].includes(s.overflowY) || ["hidden", "clip"].includes(s.overflowX) || el.clientHeight < innerHeight * 0.5) continue;
            if (el.scrollWidth > el.clientWidth + 1) out.push(label(el) + " " + el.scrollWidth + " in " + el.clientWidth);
          }
          return out; })()`);
        found.forEach((f) => bad.push(`${path}: ${f}`));
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.slice(0, 6).join("; ") : "no sideways scroll in tall panels" };
    },
  },
  {
    id: "R05",
    said: "16 Dec 2026 (step pages) and again 23 Dec 2026: back must go to the previous step, not somewhere else.",
    title: "Phone: Späť and the phone's own Back both go one step back",
    run: () => stepBack(PHONE),
  },
  {
    id: "R06",
    said: "23 Dec 2026 (desktop step pages): the same back rules as the phone.",
    title: "Computer: Späť and the browser's Back both go one step back",
    run: () => stepBack(DESKTOP),
  },
  {
    id: "R07",
    said: "23 Dec 2026: the compare page's Späť and \"Vybrať túto cestu\" have to lead back to the route step (the back-button mistake was fixed on one page and still on another).",
    title: "Compare page (/cesty): Späť leads to the route step",
    async run() {
      const v = await open(`/trasa/${TRIP}/cesty`, { vp: PHONE });
      const hrefs = await v.page.evaluate(() => [...document.querySelectorAll("a")].filter((a) => /Späť/.test(a.textContent)).map((a) => a.getAttribute("href")));
      const wrong = hrefs.filter((h) => !/#krok-1$/.test(h ?? ""));
      let landed = "";
      if (await clickText(v.page, /Späť/)) {
        await v.page.waitForTimeout(3000);
        landed = `${await v.page.evaluate(() => location.pathname + location.hash)} (plan page ${await planPage(v.page)})`;
      }
      await v.close();
      const ok = hrefs.length > 0 && !wrong.length && /#krok-1/.test(landed);
      return { ok, detail: !hrefs.length ? "no Späť link found" : `Späť links: ${hrefs.join(", ")}; after tapping: ${landed || "nothing happened"}` };
    },
  },
  {
    id: "R08",
    said: "23 Dec 2026 (round 3): \"Naplánovať výlet\" reloaded the whole page.",
    title: "\"Naplánovať výlet\" opens step 1 without reloading the page",
    async run() {
      const out = [];
      let ok = true;
      for (const [name, vp] of [["phone", PHONE], ["computer", DESKTOP]]) {
        const v = await open(`/trasa/${TRIP}`, { vp });
        await v.page.evaluate(() => (window.__regressionMark = 1));
        const clicked = await clickText(v.page, /Naplánovať výlet/);
        await v.page.waitForTimeout(2000);
        const kept = await v.page.evaluate(() => window.__regressionMark === 1).catch(() => false);
        const h = await hash(v.page);
        if (!clicked || !kept || h !== "#krok-1") ok = false;
        out.push(`${name}: ${!clicked ? "button not found" : kept ? `no reload, now ${h || "no step"}` : "PAGE RELOADED"}`);
        await v.close();
      }
      return { ok, detail: out.join("; ") };
    },
  },
  {
    id: "R09",
    said: "1 Dec 2026 (C259): \"4 clicks before All trips appeared\": every route tried was a new page to go back through.",
    title: "Trying another route doesn't add pages to the back history",
    async run() {
      const v = await open(`/trasa/${TRIP}#krok-1`, { vp: PHONE });
      const before = await v.page.evaluate(() => history.length);
      const rows = v.page.locator(`li a[href^="/trasa/"]:not([aria-current])`);
      let picked = 0;
      for (let i = 0; i < (await rows.count()) && picked < 2; i++) {
        if (await rows.nth(i).isVisible()) {
          await rows.nth(i).click();
          await v.page.waitForTimeout(2500);
          picked++;
        }
      }
      const after = await v.page.evaluate(() => history.length);
      await v.close();
      if (!picked) return { ok: false, detail: "no other route row found on step 1" };
      return { ok: after === before, detail: `${picked} routes tried, history ${before} -> ${after}` };
    },
  },
  {
    id: "R10",
    said: "28 Nov 2026 (C239): Moje výlety and a trip pointed back at each other in a loop.",
    title: "Moje výlety never links back to a trip page",
    async run() {
      const v = await open(`/trasa/${TRIP}`, { vp: PHONE });
      await v.page.goto(`${BASE}/ulozene`, { waitUntil: "load" });
      await v.page.waitForTimeout(2000);
      const backs = await v.page.evaluate(() => [...document.querySelectorAll("a")].filter((a) => /^\s*←/.test(a.textContent)).map((a) => `${a.textContent.trim()} -> ${a.getAttribute("href")}`));
      await v.close();
      const bad = backs.filter((b) => /-> .*\/trasa\//.test(b));
      return { ok: !bad.length, detail: backs.length ? backs.join("; ") : "no back link on the page" };
    },
  },
  {
    id: "R11",
    said: "15 Nov 2026 (C170, C99): a trip opened from a town page has to lead back to that town page and keep its start.",
    title: "A trip opened with ?z=<town> shows \"Okolo <town>\" back to the town page",
    async run() {
      const v = await open(`/trasa/${TRIP}?z=${TOWN}`, { vp: PHONE, storage: {} });
      await v.page.waitForTimeout(1500);
      const link = await v.page.evaluate((town) => [...document.querySelectorAll("a")].map((a) => `${a.textContent.trim()} -> ${a.getAttribute("href")}`).find((s) => s.includes(`/vylety-z/${town}`)), TOWN);
      await v.close();
      return { ok: !!link && /Okolo/.test(link), detail: link ?? "no link back to the town page" };
    },
  },
  {
    id: "R12",
    said: "8 Nov 2026 (C100): town-page rows opened scrolled to the far right at 1280 px.",
    title: "Town page rows start at their left end",
    async run() {
      const bad = [];
      for (const town of [TOWN, "kosice", "bratislava"]) {
        const v = await open(`/vylety-z/${town}`, { vp: { ...DESKTOP, width: 1280 } });
        const found = await v.page.evaluate(`(() => { const label = ${label};
          return [...document.querySelectorAll("body *")].filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1 && el.scrollLeft > 1)
            .map((el) => label(el) + " at " + Math.round(el.scrollLeft) + " px"); })()`);
        found.forEach((f) => bad.push(`${town}: ${f}`));
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.slice(0, 5).join("; ") : "every row starts at the left" };
    },
  },
  {
    id: "R13",
    said: "15 Nov 2026 (C166): on the phone the \"back to all trips\" button sat on top of the trip's kind pill.",
    title: "Phone trip page: the back pill overlaps nothing, even with a very long trip name",
    async run() {
      const v = await open(`/trasa/${TRIP}`, { vp: PHONE });
      await v.page.evaluate((long) => document.querySelectorAll("h1").forEach((h) => (h.textContent = long)), LONG);
      await v.page.waitForTimeout(400);
      const hits = await v.page.evaluate(`(() => { const shown = ${SHOWN}; const label = ${label};
        const back = [...document.querySelectorAll("a")].find((a) => /Všetky výlety/.test(a.textContent) && shown(a));
        if (!back) return ["(no Všetky výlety link)"];
        const b = back.getBoundingClientRect();
        return [...document.querySelectorAll("a, button, h1, h2, p, span, img")]
          .filter((el) => shown(el) && !back.contains(el) && !el.contains(back) && !el.closest(".maplibregl-map"))
          .filter((el) => { const r = el.getBoundingClientRect(); return Math.min(r.right, b.right) - Math.max(r.left, b.left) > 2 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 2; })
          // Something a person can see and read or tap: empty decoration (fades, lines) is left out.
          .filter((el) => el.tagName === "A" || el.tagName === "BUTTON" || el.textContent.trim())
          .map(label).slice(0, 5); })()`);
      await v.close();
      return { ok: !hits.length, detail: hits.length ? `overlaps ${hits.join(", ")}` : "back pill is clear" };
    },
  },
  {
    id: "R14",
    said: "23 Dec 2026 (custom routes): buttons show the hand cursor.",
    title: "Computer: every button and link shows the hand cursor",
    async run() {
      const bad = [];
      for (const path of ["/", `/trasa/${TRIP}`, `/trasa/${TRIP}#krok-1`, `/trasa/${TRIP}#krok-2`, `/trasa/${TRIP}#krok-3`, `/trasa/${TRIP}#krok-4`, `/trasa/${TRIP}/cesty`, "/ulozene"]) {
        const v = await open(path, { vp: DESKTOP });
        const found = await v.page.evaluate(`(() => { const shown = ${SHOWN}; const label = ${label};
          return [...document.querySelectorAll("button:not([disabled]), a[href], [role=button], [role=switch], [role=tab], summary")]
            .filter((el) => shown(el) && !el.closest(".maplibregl-ctrl-attrib") && el.getAttribute("aria-disabled") !== "true")
            .filter((el) => getComputedStyle(el).cursor !== "pointer")
            .map(label); })()`);
        found.forEach((f) => bad.push(`${path}: ${f}`));
        await v.close();
      }
      const uniq = [...new Set(bad)];
      return { ok: !uniq.length, detail: uniq.length ? `${uniq.length} without a hand: ${uniq.slice(0, 8).join("; ")}` : "all show the hand" };
    },
  },
  {
    id: "R15",
    said: "8 Nov 2026 (C115, C120): the search fields showed an inner and an outer outline (double ring) when tapped.",
    title: "A focused search field has one ring, not a border plus a separate outline",
    async run() {
      const bad = [];
      for (const [name, vp] of [["phone", PHONE], ["computer", DESKTOP]]) {
        const v = await open("/", { vp });
        const ids = await v.page.evaluate(`(() => { const shown = ${SHOWN};
          return [...document.querySelectorAll("input[type=search], input[placeholder]")].filter(shown).map((el, i) => (el.dataset.regFocus = String(i))); })()`);
        for (const i of ids) {
          const el = v.page.locator(`[data-reg-focus="${i}"]`);
          await el.focus();
          await v.page.waitForTimeout(200);
          const s = await el.evaluate((e) => {
            const c = getComputedStyle(e);
            return { b: parseFloat(c.borderTopWidth), o: c.outlineStyle === "none" ? 0 : parseFloat(c.outlineWidth), off: parseFloat(c.outlineOffset), ph: e.placeholder };
          });
          if (s.b > 0 && s.o > 0 && s.off > 0) bad.push(`${name} "${s.ph}": ${s.b}px border + ${s.o}px outline ${s.off}px out`);
        }
        await v.close();
      }
      return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "one ring on focus" };
    },
  },
  {
    id: "R16",
    said: "15 Dec 2026: Peter dislikes the indented (inset) highlight on the \"Použiť moju polohu\" button; it lights up whole.",
    title: "\"Použiť moju polohu\" has no inset highlight (resting, hover, focus)",
    async run() {
      // Home with no start shows the start card with the button; the start chip opens it where it is folded.
      const v = await open("/", { vp: DESKTOP, storage: {} });
      // The start chip (or "Zadať štart") opens the start sheet where the button lives.
      const chips = v.page.locator("[data-start-chip], [data-start-search]");
      let opened = false;
      for (let i = 0; i < (await chips.count()) && !opened; i++) if (await chips.nth(i).isVisible()) { await chips.nth(i).click(); opened = true; }
      if (!opened) await clickText(v.page, /Zadať štart|Napíšte mesto|Vybrať mesto/);
      await v.page.waitForTimeout(800);
      const btn = v.page.locator("button").filter({ hasText: /Použiť moju polohu/ });
      let target = null;
      for (let i = 0; i < (await btn.count()); i++) if (await btn.nth(i).isVisible()) target = btn.nth(i);
      if (!target) {
        await v.close();
        return { ok: true, skipped: true, detail: "button not on screen in this flow (checked nothing)" };
      }
      const states = [];
      const shadow = () => target.evaluate((e) => getComputedStyle(e).boxShadow);
      states.push(["resting", await shadow()]);
      await target.hover();
      await v.page.waitForTimeout(250);
      states.push(["hover", await shadow()]);
      await target.focus();
      states.push(["focus", await shadow()]);
      await v.close();
      const bad = states.filter(([, s]) => /inset/.test(s));
      return { ok: !bad.length, detail: bad.length ? bad.map(([k, s]) => `${k}: ${s}`).join("; ") : "no inset shadow" };
    },
  },
  {
    id: "R17",
    said: "15 Nov 2026 (C164): every page in English too, \"so I don't have to do anything later\".",
    title: "Every page has a working /en twin with lang=\"en\"",
    async run() {
      const paths = ["/", "/ako-to-funguje", "/aplikacia", "/caste-otazky", "/nahlasit-chybu", "/napiste-nam", "/o-nas", "/podmienky", "/poslat-fotku", "/pristupnost", "/statistiky", "/sukromie", "/ulozene", "/nastavenia", "/nastavenia/upozornenia", "/uzavery", "/zdroje", `/trasa/${TRIP}`, `/trasa/${TRIP}/cesty`, `/vylety-z/${TOWN}`];
      const ctx = await browser.newContext();
      const bad = [];
      for (const p of paths) {
        const sk = await ctx.request.get(BASE + p, { maxRedirects: 3 });
        const en = await ctx.request.get(BASE + (p === "/" ? "/en" : `/en${p}`), { maxRedirects: 3 });
        if (sk.status() >= 400) continue; // not a page any more
        const html = await en.text();
        // worker.ts writes lang="en" on Cloudflare; a local `next start` has app/en/layout.tsx's one-line script instead.
        const lang = /<html[^>]*lang="([a-z-]+)"/i.exec(html)?.[1];
        const english = lang === "en" || html.includes('document.documentElement.lang="en"');
        if (en.status() >= 400 || !english) bad.push(`${p}: /en ${en.status()} lang=${lang ?? "?"}`);
      }
      await ctx.close();
      return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `${paths.length} pages, all with an English twin` };
    },
  },
  {
    id: "R18",
    said: "22 Dec 2026 (C295) and 15 Nov (C164): the English site must read as English, no Slovak left over.",
    title: "English trip page and steps show no Slovak button words",
    async run() {
      const words = ["Naplánovať", "Ďalej", "Späť", "Všetky výlety", "Uložiť", "Zdieľať", "Zastávky", "Dobré vedieť", "Kedy pôjdete", "Ako pôjdete", "Kadiaľ", "Váš deň", "minút", "hodín", "Porovnať"];
      const bad = [];
      for (const path of [`/en/trasa/${TRIP}`, `/en/trasa/${TRIP}#krok-1`, `/en/trasa/${TRIP}#krok-2`, `/en/trasa/${TRIP}#krok-4`]) {
        for (const vp of [PHONE, DESKTOP]) {
          const v = await open(path, { vp });
          const text = await v.page.evaluate(() => document.body.innerText);
          for (const w of words) if (text.includes(w)) bad.push(`${path} (${vp.width}px): "${w}"`);
          await v.close();
        }
      }
      const uniq = [...new Set(bad)];
      return { ok: !uniq.length, detail: uniq.length ? uniq.slice(0, 8).join("; ") : "no Slovak button words" };
    },
  },
  {
    id: "R19",
    said: "23 Dec 2026 (desktop round 6) and 22 Oct (first visit after a deploy was buggy): no errors or React warnings on the main pages.",
    title: "No script errors or React warnings in the console",
    async run() {
      const bad = [];
      // Map tiles and outside services may be out of reach on a test machine: a failed download is not a page bug.
      const noise = /Failed to load resource|net::ERR|tiles|openfreemap|AJAXError|ERR_NAME_NOT_RESOLVED|status of 4\d\d|status of 5\d\d|Content Security Policy.*(umami|cloudflareinsights)/i;
      for (const [path, vp] of [["/", PHONE], [`/trasa/${TRIP}`, PHONE], [`/trasa/${TRIP}#krok-1`, PHONE], [`/trasa/${TRIP}#krok-5`, PHONE], [`/trasa/${TRIP}`, DESKTOP], [`/trasa/${TRIP}#krok-1`, DESKTOP], [`/trasa/${TRIP}/cesty`, DESKTOP], ["/ulozene", DESKTOP], [`/vylety-z/${TOWN}`, DESKTOP]]) {
        const v = await open(path, { vp });
        for (const l of v.logs) {
          if (l.type !== "error" && !(l.type === "warning" && /Warning:|unique "key"|hydrat/i.test(l.text))) continue;
          if (noise.test(l.text)) continue;
          bad.push(`${path} (${vp.width}px): ${l.text.slice(0, 160)}`);
        }
        await v.close();
      }
      const uniq = [...new Set(bad)];
      return { ok: !uniq.length, detail: uniq.length ? uniq.slice(0, 6).join(" | ") : "console clean" };
    },
  },
  {
    id: "R20",
    soft: true,
    said: "23 Dec 2026 16:59: on computers each step fills 70-95 % of the screen height and needs no scrolling; scrolling only for long lists (Váš deň scrolls).",
    title: "Computer: steps 1-4 fit the screen without scrolling",
    async run() {
      const out = [];
      let ok = true;
      for (const n of [1, 2, 3, 4]) {
        const v = await open(`/trasa/${TRIP}#krok-${n}`, { vp: DESKTOP });
        const m = await v.page.evaluate(() => {
          const scrollers = [document.scrollingElement, ...document.querySelectorAll("body *")].filter((el) => el && el.scrollHeight > el.clientHeight + 4 && (el === document.scrollingElement || ["auto", "scroll"].includes(getComputedStyle(el).overflowY)) && !el.closest(".maplibregl-map"));
          return scrollers.map((el) => el.scrollHeight - el.clientHeight).reduce((a, b) => Math.max(a, b), 0);
        });
        if (m > 24) ok = false;
        out.push(`step ${n}: ${m > 24 ? `scrolls ${m} px` : "fits"}`);
        await v.close();
      }
      return { ok, detail: out.join("; ") };
    },
  },
  {
    id: "R21",
    said: "16 Dec 2026 (step pages, small fixes): tap targets at least 44 px.",
    title: "Phone step pages: Späť, Ďalej and the back button are at least 44 px to tap",
    async run() {
      const bad = [];
      for (const n of [1, 2, 3, 4, 5]) {
        const v = await open(`/trasa/${TRIP}#krok-${n}`, { vp: PHONE });
        const found = await v.page.evaluate(`(() => { const shown = ${SHOWN}; const label = ${label};
          const fixed = (el) => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).position === "fixed") return true; return false; };
          // The step bar's 32 px dots and the small "Ešte N nižšie" pill were Peter's own picks (16 and 18 Dec), so they don't count.
          return [...document.querySelectorAll("button, a[href]")].filter((el) => shown(el) && fixed(el) && !el.closest(".maplibregl-map") && !el.closest("nav") && !/nižšie/.test(el.textContent))
            .filter((el) => { const r = el.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; })
            .map((el) => { const r = el.getBoundingClientRect(); return label(el) + " " + Math.round(r.width) + "x" + Math.round(r.height); }); })()`);
        found.forEach((f) => bad.push(`step ${n}: ${f}`));
        await v.close();
      }
      const uniq = [...new Set(bad)];
      return { ok: !uniq.length, detail: uniq.length ? uniq.slice(0, 8).join("; ") : "all 44 px or more" };
    },
  },  {
    id: "R22",
    said: "24 Dec 2026 (iPhone app and web): after loading or refreshing, the first tap shows the button pressed but does nothing.",
    title: "Phone home: the first tap does its job and the map waits until the tap is over",
    async run() {
      // The phone home starts its map on first use. Started inside the tap, iPhone Safari dropped the tap (WebKit
      // cancels a tap when the page changes under it). A desktop browser can't show the drop, so this checks the cause:
      // no map is being made right after the tap, the tap worked, and the map still comes a moment later.
      // The map also starts on its own a few seconds after the page goes quiet; a slow load can get there first, so try again.
      let detail = "map already there before the first tap, three times";
      for (let round = 0; round < 3; round++) {
        // A tall phone window: the "S deťmi" toggle must be on the first screen, or Playwright scrolls to it before the
        // tap and the scroll (rightly) starts the map first. Since the photo cards of 28 Dec 2026 it sits below 844 px.
        const v = await open("/", { vp: { ...PHONE, height: 1100 }, wait: 1500 });
        const kids = v.page.locator("button[aria-pressed]:visible").filter({ hasText: /deťmi/ }).first();
        const canvas = () => v.page.evaluate(() => !!document.querySelector(".maplibregl-canvas"));
        if (await canvas()) {
          await v.close();
          continue;
        }
        await kids.tap();
        await v.page.waitForTimeout(300);
        const during = await canvas();
        const pressed = await kids.getAttribute("aria-pressed");
        await v.page.waitForTimeout(4000);
        const after = await canvas();
        await v.close();
        detail = `${pressed === "true" ? "tap worked" : "TAP IGNORED"}; map ${during ? "STARTED DURING THE TAP" : "waited"}; ${after ? "map came after" : "MAP NEVER CAME"}`;
        return { ok: !during && pressed === "true" && after, detail };
      }
      return { ok: false, detail };
    },
  },
  {
    id: "R23",
    said: "24 Dec 2026: when switching routes on the intro page, the photo is only on the main route and the others have none.",
    title: "Every route of a place shows the place's photo at the top",
    async run() {
      const out = [];
      const srcs = new Set();
      let ok = true;
      for (const slug of [TRIP, `${TRIP}-koliba`, `${TRIP}-zelezna-studnicka`]) {
        const v = await open(`/trasa/${slug}`, { vp: DESKTOP, wait: 1500 });
        const src = await v.page.evaluate(() => [...document.querySelectorAll("main img")].map((i) => i.getAttribute("src") || "").find((s) => /wikimedia|\/photos\//.test(s)) ?? null);
        await v.close();
        if (!src) ok = false;
        else srcs.add(src.replace(/\/\d+px-/, "/"));
        out.push(`${slug}: ${src ? "photo" : "NO PHOTO"}`);
      }
      if (srcs.size > 1) ok = false;
      return { ok, detail: out.join("; ") + (srcs.size > 1 ? "; DIFFERENT PHOTOS" : "") };
    },
  },
  {
    id: "R24",
    said: "24 Dec 2026: the big \"Naplánovať výlet\" must show on the first screen of small laptops, with the full map under it.",
    title: "Computer intro: the big plan button is on the first screen of a 1366x768 laptop window",
    async run() {
      // A 1366x768 laptop shows about 643 px of page once tabs, the address bar and the taskbar are counted.
      const v = await open(`/trasa/${TRIP}`, { vp: { width: 1366, height: 643, isMobile: false, hasTouch: false }, wait: 1500 });
      const m = await v.page.evaluate(() => {
        const b = document.querySelector("[data-intro-start] button");
        const map = document.querySelector("[data-side-card] [data-map-box]");
        return { bottom: b ? Math.round(b.getBoundingClientRect().bottom) : null, map: map ? Math.round(map.getBoundingClientRect().height) : 0 };
      });
      await v.close();
      const ok = m.bottom !== null && m.bottom <= 643 && m.map >= 300;
      return { ok, detail: m.bottom === null ? "NO BIG BUTTON" : `button ends at ${m.bottom} px of 643; map ${m.map} px tall` };
    },
  },  {
    id: "R26",
    said: "24 Dec 2026 (a tester, via Peter): on the trip page \"Áno, zapísať\" does nothing when tapped, and the \"Na trase uvidíte\" cards are not clickable either.",
    title: "Trip intro: \"Áno, zapísať\" opens the visit window and the sights are plain information",
    async run() {
      const out = [];
      let ok = true;
      for (const vp of [PHONE, DESKTOP]) {
        const name = vp === PHONE ? "phone" : "computer";
        const v = await open(`/trasa/${TRIP}`, { vp });
        const tap = (l) => (vp.hasTouch ? l.tap() : l.click());
        const link = v.page.locator("button:visible", { hasText: "Áno, zapísať" }).first();
        if (await link.count()) {
          await tap(link);
          await v.page.waitForTimeout(800);
          const dialog = await v.page.locator("[role=dialog]:visible, dialog[open]").count();
          if (!dialog) ok = false;
          out.push(`${name}: Áno, zapísať ${dialog ? "opens the window" : "DOES NOTHING"}`);
          await v.page.keyboard.press("Escape");
          await v.page.waitForTimeout(500);
        } else {
          ok = false;
          out.push(`${name}: NO "Áno, zapísať" LINK`);
        }
        // Peter's pick C (24 Dec 2026): the places are plain information, not boxes that look like buttons.
        const boxed = await v.page.evaluate(() =>
          [...document.querySelectorAll("[data-sights] li")].filter((li) => li.offsetParent && (parseFloat(getComputedStyle(li).borderTopWidth) > 0 || li.querySelector("button, a"))).length,
        );
        if (boxed) ok = false;
        out.push(`${name}: sights ${boxed ? `${boxed} LOOK LIKE BUTTONS` : "plain"}`);
        await v.close();
      }
      return { ok, detail: out.join("; ") };
    },
  },
  {
    id: "R25",
    said: "24 Dec 2026: the intro map must show the destination, so the routes don't look like they lead to nothing.",
    title: "Computer intro: the map card shows the trip's goal pin",
    async run() {
      const v = await open(`/trasa/${TRIP}`, { vp: { width: 1440, height: 790, isMobile: false, hasTouch: false }, wait: 2500 });
      const n = await v.page.evaluate(() => document.querySelectorAll('[data-side-card] [data-map-box] [data-kind="goal"]').length);
      await v.close();
      return { ok: n === 1, detail: `${n} goal pin(s) on the intro map` };
    },
  },
];

/** R05/R06: Ďalej, then Späť, then Ďalej and the browser's own Back, must each land on the step asked for. */
async function stepBack(vp) {
  const v = await open(`/trasa/${TRIP}#krok-1`, { vp });
  const seen = [];
  const at = async () => `${await hash(v.page)}`;
  seen.push(`start ${await at()}`);
  const nextOk = await clickText(v.page, /^\s*Ďalej/);
  await v.page.waitForTimeout(1500);
  const afterNext = await at();
  seen.push(`Ďalej -> ${afterNext}`);
  await clickText(v.page, /^\s*‹?\s*Späť$/);
  await v.page.waitForTimeout(1500);
  const afterBack = await at();
  seen.push(`Späť -> ${afterBack}`);
  await clickText(v.page, /^\s*Ďalej/);
  await v.page.waitForTimeout(1500);
  await v.page.goBack();
  await v.page.waitForTimeout(1500);
  const afterBrowserBack = await at();
  const page1 = await planPage(v.page);
  seen.push(`browser Back -> ${afterBrowserBack} (${page1})`);
  await v.close();
  const ok = nextOk && afterNext === "#krok-2" && afterBack === "#krok-1" && afterBrowserBack === "#krok-1";
  return { ok, detail: nextOk ? seen.join(", ") : "no Ďalej button on step 1" };
}

// R27 (Peter, 24 Dec 2026 17:16, custom route on the phone): "tops of the bottom part are being cut off, the button to
// go to next step is at the bottom of the list, parking spot list is expanded by default, the more lower button does
// not show up normally but only at the bottom … you cant focus on the map … the pull tab is absolutely missing", and
// 17:23 "the top bar is too large. Compare against normal planning steps". The device check (scripts/device-check.mjs)
// looks for the same kinds of mistakes on every page and every screen; this pins the page they happened on.
CHECKS.push({
  id: "R27",
  said: "24 Dec 2026: custom route on the phone: next-step button at the end of the list, car park list open, no pull tab, \"more below\" only at the end, top bar taller than the normal steps.",
  title: "Phone custom route works like the normal steps: bar at the bottom, pull tab, folded car parks, \"more below\" pill, same top",
  async run() {
    const bad = [];
    const seen = [];
    const look = (page) =>
      page.evaluate(`(() => { const shown = ${SHOWN};
        const vis = (sel) => [...document.querySelectorAll(sel)].filter(shown);
        const next = vis("button, a").find((b) => /^(Ďalej|Uložiť:)/.test(b.textContent.trim()));
        const nr = next && next.getBoundingClientRect();
        const map = vis(".maplibregl-map")[0];
        const pill = vis("button").find((b) => /nižšie/.test(b.textContent));
        return {
          next: next ? { top: Math.round(nr.top), bottom: Math.round(nr.bottom) } : null,
          vh: innerHeight,
          tab: vis('button[aria-label="Zväčšiť alebo zmenšiť mapu"]').length,
          mapTop: map ? Math.round(map.getBoundingClientRect().top) : null,
          pill: !!pill && pill.getBoundingClientRect().bottom <= innerHeight,
          longer: document.documentElement.scrollHeight > innerHeight + 40,
          starts: vis('[role="radio"]').filter((r) => !/Autom|Autobusom|By car|By bus/.test(r.textContent)).length,
          moreStarts: vis("button").some((b) => /Zobraziť ďalšie/.test(b.textContent)),
        }; })()`);
    // The normal step 1 on the same phone: where its map starts is what the custom route's top has to match.
    const n = await open(`/trasa/${TRIP}#krok-1`, { vp: PHONE });
    const normal = await look(n.page);
    await n.close();
    const c = await open(`/trasa/${TRIP}/vlastna`, { vp: PHONE });
    const start = await look(c.page);
    await c.close();
    for (const [name, v] of [["start step", start]]) {
      if (!v.next) bad.push(`${name}: no Ďalej button`);
      else if (v.next.bottom > v.vh || v.next.top < v.vh - 140) bad.push(`${name}: Ďalej at ${v.next.top}-${v.next.bottom} px, not in the bottom bar of a ${v.vh} px screen`);
      if (!v.tab) bad.push(`${name}: no pull tab under the map`);
      if (v.longer && !v.pill) bad.push(`${name}: step goes on below but no "nižšie" pill on the screen`);
      if (v.starts > 4) bad.push(`${name}: ${v.starts} car parks open at once (3 nearest + "Zobraziť ďalšie")`);
      if (v.starts && !v.moreStarts && v.starts >= 3) bad.push(`${name}: no "Zobraziť ďalšie" under the car parks`);
      // Peter's complaint was a taller top; the normal steps leave a thin strip under their bar, so up to 12 px less is fine.
      if (normal.mapTop != null && v.mapTop != null && (v.mapTop > normal.mapTop + 8 || v.mapTop < normal.mapTop - 12)) bad.push(`${name}: map starts at ${v.mapTop} px, the normal steps' at ${normal.mapTop} px (top bar taller or shorter)`);
      seen.push(`${name}: Ďalej ${v.next ? `${v.next.top}-${v.next.bottom}` : "none"}/${v.vh}, tab ${v.tab}, map top ${v.mapTop} (normal ${normal.mapTop}), car parks ${v.starts}${v.moreStarts ? " + more" : ""}, pill ${v.pill}`);
    }
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : seen.join("; ") };
  },
});

// R28 (Peter, 27 Dec 2026 14:27): "the english preference does not save after turning the app off". The app opens
// the Slovak home page; a person who tapped English must get English again (lib/langChoice.ts).
CHECKS.push({
  id: "R28",
  said: "27 Dec 2026: the English choice is lost after closing the app and opening it again.",
  title: "iPhone app: after a tap on English in the menu, opening the app again shows the English home page",
  async run() {
    const ctx = await browser.newContext({ viewport: { width: PHONE.width, height: PHONE.height }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "sk-SK" });
    await ctx.route(/umami/, (r) => r.fulfill({ status: 204, body: "" }));
    // What the iPhone app puts on every page before the page's own scripts (ios/Turuj/Bridge.swift).
    await ctx.addInitScript(() => {
      window.TurujApp = { platform: "ios", version: "test", api: 1, features: ["reminders"], call: () => Promise.resolve(null) };
      try {
        localStorage.setItem("turuj-start", JSON.stringify({ lat: 48.1486, lon: 17.1077, label: "Bratislava" }));
      } catch {
        // Storage blocked: the check below says so.
      }
    });
    const page = await ctx.newPage();
    const bad = [];
    try {
      await page.goto(`${BASE}/?utm_source=ios`, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(1500);
      await page.locator('button[aria-label="Menu"]').first().click().catch(() => bad.push("no menu button"));
      await page.waitForTimeout(500);
      const en = page.locator('a[hreflang="en"]').filter({ hasText: "English" }).first();
      if (!(await en.count())) bad.push('no "English" in the menu');
      else {
        await Promise.all([page.waitForURL(/\/en(\?|$|\/)/, { timeout: 30000 }), en.click()]);
        // The app is closed and opened again: it loads its Slovak start page.
        await page.goto(`${BASE}/?utm_source=ios`, { waitUntil: "load", timeout: 60000 });
        await page.waitForTimeout(1500);
        const path = new URL(page.url()).pathname;
        if (path !== "/en") bad.push(`opened again on ${path}, not /en`);
        // And back to Slovak sticks the same way.
        await page.locator('button[aria-label="Menu"]').first().click().catch(() => bad.push("no Menu button on the English page"));
        await page.waitForTimeout(500);
        const sk = page.locator('a[hreflang="sk"]').filter({ hasText: "Slovensky" }).first();
        if (await sk.count()) {
          await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/en"), { timeout: 30000 }), sk.click()]);
          await page.goto(`${BASE}/?utm_source=ios`, { waitUntil: "load", timeout: 60000 });
          await page.waitForTimeout(1000);
          if (new URL(page.url()).pathname !== "/") bad.push(`after Slovensky, opened again on ${new URL(page.url()).pathname}`);
        } else bad.push('no "Slovensky" in the English menu');
      }
    } finally {
      await ctx.close();
    }
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "English kept after reopening; Slovensky kept too" };
  },
});

// R29 (Peter, 27 Dec 2026 17:31): "ipad works in vertical mode like a big phone, and in horizontal like pc". The
// computer layout needs 1024 px AND a sideways screen or a mouse (lib/layoutQuery.ts); iPad Pro 13 upright is 1032 px.
CHECKS.push({
  id: "R29",
  said: "27 Dec 2026: an iPad upright works like a big phone, on its side like a computer.",
  title: "iPad Pro 13: upright gets the phone layout, sideways the computer layout",
  async run() {
    const bad = [];
    const phoneLogo = `(() => { const el = document.querySelector('[data-topbar] a[aria-label="Túruj"][class~="lg:hidden"]'); return !!el && getComputedStyle(el).display !== "none"; })()`;
    for (const [vp, want] of [
      [{ width: 1032, height: 1376, isMobile: true, hasTouch: true }, "phone"],
      [{ width: 1376, height: 1032, isMobile: true, hasTouch: true }, "computer"],
      [{ width: 1100, height: 1300, isMobile: false, hasTouch: false }, "computer"],
    ]) {
      for (const path of ["/", `/trasa/${TRIP}`]) {
        const v = await open(path, { vp });
        const phone = await v.page.evaluate(phoneLogo);
        if ((phone ? "phone" : "computer") !== want) bad.push(`${path} at ${vp.width}x${vp.height}${vp.hasTouch ? " touch" : " mouse"}: ${phone ? "phone" : "computer"} layout, wanted ${want}`);
        await v.close();
      }
    }
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "upright iPad = phone layout, sideways iPad and a tall computer window = computer layout" };
  },
});

// R30 (Peter, 27 Dec 2026 18:48): on an upright iPad the content sat in the middle 80% ("no other app ... has this problem").
CHECKS.push({
  id: "R30",
  said: "27 Dec 2026: upright iPad showed the content only in the middle, not left to right.",
  title: "Upright iPads: home and trip page content, header and photo use the whole width",
  async run() {
    const bad = [];
    for (const vp of [{ width: 1032, height: 1376, isMobile: true, hasTouch: true }, { width: 820, height: 1180, isMobile: true, hasTouch: true }]) {
      for (const [path, sel] of [["/", "header"], [`/trasa/${TRIP}`, "[data-trip-col] > header"]]) {
        const v = await open(path, { vp });
        const r = await v.page.evaluate((sel) => { const h = document.querySelector(sel); if (!h) return null; const b = h.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(innerWidth - b.right) }; }, sel);
        if (!r) bad.push(`${path} at ${vp.width}: no header`);
        else if (r.l > 1 || r.r > 1) bad.push(`${path} at ${vp.width}: header stops ${r.l} px from the left, ${r.r} px from the right`);
        await v.close();
      }
    }
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "headers run edge to edge on upright iPads" };
  },
});

// R31 (Peter, 28 Dec 2026): "the stats in settings in slovak have bad wording when low amounts are set in". The word
// after a number changes with it: 1 uložený výlet, 2-4 uložené výlety, 0 and 5+ uložených výletov (lib/countWords.ts).
CHECKS.push({
  id: "R31",
  said: "28 Dec 2026: Nastavenia said \"1 uložené výlety\" (wrong Slovak word form after low numbers).",
  title: "Nastavenia with one saved trip says \"1 uložený výlet\" and \"0 máp offline\"",
  async run() {
    const trip = { slug: "test-sitno", name: "Sitno", date: "2027-06-12", time: "8:00", sun: { lat: 48.4, lon: 18.88 } };
    const v = await open("/nastavenia", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const text = await v.page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
    await v.close();
    const bad = [];
    if (!/1 uložený výlet/.test(text)) bad.push('no "1 uložený výlet"');
    if (/1 uložené výlety/.test(text)) bad.push('says "1 uložené výlety"');
    if (!/0 máp offline/.test(text)) bad.push('no "0 máp offline"');
    if (!/z 1 uloženého výletu/.test(text)) bad.push('no "z 1 uloženého výletu"');
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "word forms right for 1 trip and 0 maps" };
  },
});

// R32 (Peter, 29 Dec 2026): "people have a tendency to start interacting with the map straight away. That does not
// currently work since the first interaction they make makes the bottom part go down." The touch that grows a step's
// map has to keep moving it (lib/mapGestures.ts, TrailMap followGrow). A finger drag from the resting map: a pin on
// the map must follow the finger the whole way, and the map must end up grown.
CHECKS.push({
  id: "R32",
  said: "29 Dec 2026: on a planning step the first drag on the map only grew the map; the map itself did not move.",
  title: "Phone step: the first drag on the map grows it and moves the map with the finger",
  async run() {
    const v = await open(`/trasa/${TRIP}#krok-1`, { wait: 1500 });
    const { page, ctx } = v;
    const MAP = "[data-step-current] [data-step-map]";
    await page.waitForSelector(`${MAP} .maplibregl-canvas`, { timeout: 30000 });
    await page.waitForTimeout(2500);
    const box = await page.locator(`${MAP} .step-map-box`).boundingBox();
    const pin = () =>
      page.evaluate((sel) => {
        const m = document.querySelector(`${sel} .maplibregl-marker`);
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return [r.x, r.y];
      }, MAP);
    const p0 = await pin();
    if (!box || !p0) {
      await v.close();
      return { ok: false, detail: "no step map or no pin on it to measure" };
    }
    const cdp = await ctx.newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 20; i++) {
      await page.waitForTimeout(25);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - i * 6, y: y + i * 4 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(600);
    const p1 = await pin();
    const grown = await page.evaluate(() => "mapOpen" in document.documentElement.dataset);
    await v.close();
    const dx = Math.round(p1[0] - p0[0]);
    const dy = Math.round(p1[1] - p0[1]);
    // The finger went 120 px left and 80 px down.
    const follows = Math.abs(dx + 120) <= 12 && Math.abs(dy - 80) <= 12;
    return {
      ok: follows && grown,
      detail: `${grown ? "map grew" : "map did NOT grow"}; finger moved -120, +80 px, the pin ${dx}, ${dy > 0 ? "+" : ""}${dy} px`,
    };
  },
});

// R33 (Peter, 30 Dec 2026): Moje výlety buttons were "very bad and not really visually or functionally sound": up to
// five buttons a card, and "Odstrániť" took a plan away in one tap. Option A: one main button, share and "⋯"; a
// future plan has no "Začať výlet"; "Zrušiť plán" in the "⋯" window asks first.
CHECKS.push({
  id: "R33",
  said: "30 Dec 2026: Moje výlety cards had up to five same-weight buttons and deleted a plan in one tap.",
  title: "Moje výlety: a future plan shows at most 3 buttons, no \"Začať výlet\", and cancelling asks first",
  async run() {
    const trip = { slug: "test-sitno", name: "Sitno", date: "2027-06-12", time: "8:00", driveMin: 60, hikeMin: 180, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2026-12-30T10:00:00Z", offline: "none" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const { page } = v;
    const bad = [];
    const card = page.locator("[data-plan-card]").first();
    // The sun dial's own play button is part of the drawing, not an action.
    const labels = await card.locator("button").evaluateAll((bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.getAttribute("aria-label") || b.textContent.trim()).filter((l) => !/^Prehrať/.test(l)));
    if (labels.length > 3) bad.push(`${labels.length} buttons: ${labels.join(", ")}`);
    if (labels.some((l) => /Začať výlet/.test(l))) bad.push("future plan offers Začať výlet");
    const more = card.locator('button[aria-label="Ďalšie možnosti"]');
    if (!(await more.count())) bad.push("no ⋯ button");
    else {
      await more.click();
      await page.getByRole("button", { name: "Zrušiť plán" }).click();
      await page.waitForTimeout(400);
      const still = await page.locator("[data-plan-card]").count();
      if (!still) bad.push("one tap on Zrušiť plán removed the plan without asking");
      if (!(await page.getByRole("button", { name: "Áno, zrušiť plán" }).count())) bad.push("no \"Áno, zrušiť plán\" question");
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `buttons: ${labels.join(", ")}; cancel asks first` };
  },
});

// R40 (Peter, 1 Jan 2027): "the post trip screens looked awful". A plan whose day has passed: "yes, we went" opens the
// done screen (design A, look "White 2"): the photo at the top takes the free height, so the screen has no blank space
// below Hotovo; Hotovo closes it and the place is in Navštívené.
CHECKS.push({
  id: "R40",
  said: "1 Jan 2027: the after-trip screens looked awful (a plain pop-up, then nothing).",
  title: "After a trip: \"yes, we went\" opens the done screen with no blank space, Hotovo lands in Navštívené",
  async run() {
    const trip = { slug: TRIP, name: "Kamzík", date: "2026-12-20", time: "9:00", driveMin: 20, hikeMin: 90, start: null, sun: { lat: 48.18, lon: 17.09 }, savedAt: "2026-12-19T10:00:00Z", offline: "none" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const { page } = v;
    const bad = [];
    const went = page.getByRole("button", { name: /^(Áno, boli sme|Boli sme tu)$/ }).first();
    if (!(await went.count())) bad.push("no \"yes, we went\" button on the passed plan");
    else {
      await went.click();
      await page.waitForTimeout(700);
      const dlg = page.getByRole("dialog", { name: "Pekná túra!" });
      if (!(await dlg.count())) bad.push("no done screen (\"Pekná túra!\")");
      else {
        const done = dlg.getByRole("button", { name: "Hotovo" });
        const box = await done.boundingBox();
        const gap = box ? PHONE.height - (box.y + box.height) : 999;
        if (gap > 60) bad.push(`${Math.round(gap)} px blank below Hotovo`);
        await done.click();
        await page.waitForTimeout(700);
        if (await page.getByRole("dialog", { name: "Pekná túra!" }).count()) bad.push("Hotovo did not close it");
        if (!(await page.locator("[data-visited-list]").count())) bad.push("the place is not in Navštívené");
      }
    }
    await page.screenshot({ path: `${OUT}/R40-after.png` }).catch(() => {});
    await v.close();
    // Computer (Peter 1 Jan 2027 22:26: "a bit jarring on desktop"): a window as wide as a phone, not a screen-wide photo.
    const d = await open("/ulozene?ukazka=po-vylete", { vp: DESKTOP });
    const w = await d.page.getByRole("button", { name: "Hotovo" }).evaluate((el) => el.closest(".overflow-y-auto")?.getBoundingClientRect().width ?? 0).catch(() => 0);
    if (!w) bad.push("computer: no done screen on ?ukazka=po-vylete");
    else if (w > 680) bad.push(`computer: the done screen is ${Math.round(w)} px wide (a phone-wide window wanted)`);
    await d.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "done screen filled the phone; Hotovo closed it; Navštívené shows the place" };
  },
});

// R34 (Peter, 31 Dec 2026): taps on the phone's bottom bar were sometimes lost (read as a tiny scroll, or seemed to reach
// the page behind), and its Účet tab only opened the sign-in window the round button top right opens.
CHECKS.push({
  id: "R34",
  said: "31 Dec 2026: bottom bar taps got lost or went through; the Účet tab was a useless copy of the top-right button.",
  title: "Phone bottom bar: never scrolls, owns every tap on it, a tap opens the tab, and no Účet tab",
  async run() {
    const v = await open("/");
    const { page } = v;
    const bad = [];
    const nav = page.locator('nav[aria-label="Hlavné menu"]');
    if (!(await nav.count())) bad.push("no bottom bar on the phone home");
    else {
      const info = await nav.evaluate((n) => {
        const r = n.getBoundingClientRect();
        const hits = [0.17, 0.5, 0.83].flatMap((f) => [r.top + 8, r.bottom - 8].map((y) => n.contains(document.elementFromPoint(r.left + r.width * f, y))));
        return { touch: getComputedStyle(n).touchAction, hits, tabs: [...n.querySelectorAll("a,button")].map((e) => e.textContent.trim()) };
      });
      if (info.touch !== "none") bad.push(`bar touch-action is ${info.touch}, so a finger can start a scroll on it`);
      if (info.hits.some((h) => !h)) bad.push("something else sits on top of the bar");
      if (info.tabs.some((t) => /Účet/.test(t))) bad.push("Účet tab is back");
      const mine = nav.getByRole("link", { name: /Moje výlety/ });
      const box = await mine.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForURL(/\/ulozene/, { timeout: 5000 }).catch(() => bad.push("a tap on Moje výlety did not open it"));
      bad.length || (v.detail = info.tabs.join(" · "));
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `tabs: ${v.detail}` };
  },
});

const results = [];
// R35 (Peter, 31 Dec 2026): opening the iPhone app "starts on a weird page or kind of sends in a ghost input". The
// home is built for a first-time visitor; on a phone with saved trips and a start, Moje výlety and "Vyrážate z" came in
// after it showed and pushed everything below the header down by up to 280 px, so an early tap hit whatever slid under
// it. Now that part waits unseen until it has settled (lib/homeSettle.ts). A layout shift is only counted for what can
// be seen, so the page's shifts in its first seconds must stay near zero, and the home must still end up shown.
CHECKS.push({
  id: "R35",
  said: "31 Dec 2026: opening the app again, it starts on a weird page or sends a ghost tap.",
  title: "Phone home with saved trips (iPhone app): nothing visible jumps while the page loads, and it ends up shown",
  async run() {
    // Two plans in the coming days: home shows them as photo cards above "Vyrážate z" (the biggest jump).
    const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Bratislava" });
    const plan = (slug, name, date) => ({ slug, name, date, time: "8:00", driveMin: 60, hikeMin: 180, start: BA, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2026-12-30T10:00:00Z", offline: "none" });
    const trips = [plan("sitno", "Sitno", day(3)), plan("kamzik", "Kamzík", day(10))];
    const ctx = await browser.newContext({ viewport: { width: PHONE.width, height: PHONE.height }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "sk-SK" });
    await ctx.route(/umami/, (r) => r.fulfill({ status: 204, body: "" }));
    await ctx.addInitScript((s) => {
      try {
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
      } catch {
        // Storage blocked: the page starts empty.
      }
      // As the app puts it on every page before the page's own scripts (ios/Turuj/Bridge.swift).
      window.TurujApp = { platform: "ios", version: "1.3", api: 9, features: ["reminders"], call: async () => ({}) };
      window.__shift = 0;
      window.__worst = "";
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          if (e.hadRecentInput) continue;
          window.__shift += e.value;
          const src = (e.sources || [])[0];
          if (src && e.value > 0.01) window.__worst ||= `${src.node?.nodeName ?? "?"} moved ${Math.round(src.previousRect.y)} -> ${Math.round(src.currentRect.y)} px`;
        }
      }).observe({ type: "layout-shift", buffered: true });
    }, { "turuj-start": BA, "turuj-saved-trips": trips });
    const page = await ctx.newPage();
    // A phone's speed: on a fast computer the page is ready before it is first drawn and nothing can be seen to jump.
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    // Pictures while it loads make the browser draw frames as a phone does (an undrawn change is no shift).
    await page.goto(BASE + "/?utm_source=ios", { waitUntil: "commit", timeout: 60000 });
    for (const t0 = Date.now(); Date.now() - t0 < 5000; ) {
      await page.screenshot({ path: `${OUT}/R35-frame.png` }).catch(() => {});
      await page.waitForTimeout(150);
    }
    const got = await page.evaluate(() => ({
      shift: window.__shift,
      worst: window.__worst,
      waiting: document.documentElement.classList.contains("home-wait"),
      shown: !!document.querySelector("#moje-vylety-home") && getComputedStyle(document.querySelector("#moje-vylety-home")).visibility === "visible",
    }));
    await ctx.close();
    const ok = got.shift < 0.05 && !got.waiting && got.shown;
    return { ok, detail: `layout shift ${got.shift.toFixed(3)} (under 0.05 is fine)${got.worst ? `, ${got.worst}` : ""}; ${got.waiting ? "STILL WAITING" : "home shown"}; Moje výlety ${got.shown ? "visible" : "NOT VISIBLE"}` };
  },
});

// R36 (Peter, 31 Dec 2026, iPhone screenshot of a saved trip): "the slider looks like a spacer in the middle of the
// card, because it is the same color as the background, plus the roundedness and near proximity to the size of the
// card make it look weird". Option A: a thin line set in from the picture's edges, walked part blue up to the knob.
CHECKS.push({
  id: "R36",
  said: "31 Dec 2026: the time slider under the day picture looked like a spacer (card colour, card-wide, round).",
  title: "Phone time slider: set in from the picture's edges, thin, with a blue walked part",
  async run() {
    const trip = { slug: "test-sitno", name: "Sitno", date: "2027-06-12", time: "8:00", driveMin: 60, hikeMin: 180, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2026-12-30T10:00:00Z", offline: "none" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const r = await v.page.evaluate(() => {
      const s = [...document.querySelectorAll("input.time-slider")].find((e) => e.getClientRects().length);
      if (!s) return null;
      const pic = s.parentElement.previousElementSibling;
      const a = s.getBoundingClientRect(), b = pic.getBoundingClientRect();
      return { left: Math.round(a.left - b.left), right: Math.round(b.right - a.right), fill: s.style.getPropertyValue("--fill") };
    });
    await v.close();
    if (!r) return { ok: false, detail: "no time slider on a saved plan card" };
    const bad = [];
    if (r.left < 10 || r.right < 10) bad.push(`slider ${r.left} px / ${r.right} px from the picture's edges (want 10+)`);
    const f = parseFloat(r.fill);
    if (!(f > 0 && f < 100)) bad.push(`blue walked part is "${r.fill}"`);
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `inset ${r.left}/${r.right} px, walked part ${r.fill}` };
  },
});

// R37 (Peter, 1 Jan 2027): the "Boli ste tam?" box under a passed plan: "other day is nonsensical and cancel could be
// interpreted as just closing the box". Now "Áno, boli sme", "Presunúť", "Zmazať plán"; deleting asks in the box first.
CHECKS.push({
  id: "R37",
  said: "1 Jan 2027: the passed-plan box said \"Iný deň\" and \"Zrušiť\" (unclear; Zrušiť deleted the plan in one tap).",
  title: "Moje výlety, passed plan: \"Áno, boli sme\", \"Presunúť\", \"Zmazať plán\", and deleting asks first",
  async run() {
    const trip = { slug: "test-sitno", name: "Sitno", date: "2026-11-14", time: "8:00", driveMin: 60, hikeMin: 180, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2026-11-10T10:00:00Z", offline: "none" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const { page } = v;
    const bad = [];
    const card = page.locator("[data-plan-card]").first();
    const labels = await card.locator("button").evaluateAll((bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()));
    for (const want of ["Áno, boli sme", "Presunúť", "Zmazať plán"]) if (!labels.includes(want)) bad.push(`no "${want}"`);
    for (const old of ["Iný deň", "Zrušiť", "Boli sme tu"]) if (labels.includes(old)) bad.push(`still "${old}"`);
    if (labels.includes("Zmazať plán")) {
      await card.getByRole("button", { name: "Zmazať plán" }).click();
      await page.waitForTimeout(300);
      if (!(await page.locator("[data-plan-card]").count())) bad.push("one tap on Zmazať plán removed the plan");
      if (!(await card.getByRole("button", { name: "Áno, zmazať" }).count())) bad.push("no \"Áno, zmazať\" question");
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `buttons: ${labels.filter((l) => !/^Prehrať/.test(l)).join(", ")}; delete asks first` };
  },
});

// R38 (Peter, 1 Jan 2027, TestFlight app): "you can no longer start the trip and record it". Since 31 Dec "Začať výlet"
// showed only on the trip day and went once the planned walk was over; another day's plan had no way to start at all.
CHECKS.push({
  id: "R38",
  said: "1 Jan 2027: a trip could no longer be started (and so not recorded) in the evening or on another day's plan.",
  title: "Moje výlety: today's plan keeps \"Začať výlet\" after the planned end; another day's plan has \"Začať dnes\" in \"⋯\"",
  async run() {
    const sk = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(d);
    const today = sk(new Date());
    const later = sk(new Date(Date.now() + 9 * 86400000));
    const base = { driveMin: null, hikeMin: 30, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2027-01-01T10:00:00Z", offline: "none" };
    const trips = [
      { ...base, slug: "test-sitno", name: "Sitno", date: today, time: "0:05" },
      { ...base, slug: "test-klak", name: "Kľak", date: later, time: "8:00" },
    ];
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": trips } });
    const { page } = v;
    const bad = [];
    const cards = page.locator("[data-plan-card]");
    const todayCard = cards.filter({ hasText: "Sitno" }).first();
    const go = todayCard.getByRole("button", { name: "Začať výlet" });
    if (!(await go.count())) bad.push("today's plan after its walk has no Začať výlet");
    else {
      // Peter 1 Jan 2027: Začať výlet looked just like Zobraziť plán; it is leaf green now.
      const bg = (l) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
      const plan = cards.filter({ hasText: "Kľak" }).first().getByRole("button", { name: "Zobraziť plán" });
      if ((await plan.count()) && (await bg(go.first())) === (await bg(plan.first()))) bad.push("Začať výlet has the same colour as Zobraziť plán");
    }
    const laterCard = cards.filter({ hasText: "Kľak" }).first();
    const more = laterCard.locator('button[aria-label="Ďalšie možnosti"]');
    if (!(await more.count())) bad.push("later plan has no ⋯");
    else {
      await more.click();
      await page.waitForTimeout(300);
      if (!(await page.getByRole("button", { name: "Začať dnes" }).count())) bad.push("no Začať dnes in ⋯");
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "Začať výlet after the walk; Začať dnes in ⋯" };
  },
});

// R39 (Peter, 1 Jan 2027): "I dont like how a saved trip when editing and changing the day makes it save separately";
// and the window after saving "shows up delayed" (it waited for the offline map copy).
CHECKS.push({
  id: "R39",
  said: "1 Jan 2027: changing the day of a saved trip saved a second plan; the window after saving came up late.",
  title: "Trip page: the window after Save comes up within 1.5 s; a new day on the saved plan moves it (still one plan)",
  async run() {
    const sk = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(d);
    const day = sk(new Date(Date.now() + 2 * 86400000));
    const v = await open(`/trasa/${TRIP}${"#otvorit-den"}`, { storage: { "turuj-start": BA }, wait: 500 });
    const { page } = v;
    await page.evaluate((d) => { sessionStorage.setItem("turuj-trip-v3", JSON.stringify({ date: d, time: "08:00" })); }, day);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(4000);
    const bad = [];
    const save = page.locator("button:visible", { hasText: "Uložiť výlet" }).last();
    await save.waitFor({ timeout: 20000 });
    await page.waitForFunction((el) => !el.disabled, await save.elementHandle(), { timeout: 20000 });
    const t0 = Date.now();
    await save.click();
    try {
      await page.locator('[role="dialog"]:visible, [role="status"].pres-bar:visible').first().waitFor({ timeout: 1500 });
    } catch {
      bad.push(`nothing came up within 1.5 s of Save`);
    }
    const took = Date.now() - t0;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const plans = () => page.evaluate(() => JSON.parse(localStorage.getItem("turuj-saved-trips") || "[]").map((t) => t.date));
    const before = await plans();
    await page.evaluate(() => { location.hash = "#krok-4"; });
    await page.waitForTimeout(2500);
    const days = page.locator('[aria-label="Deň výletu"] button');
    if ((await days.count()) < 5) bad.push("no day buttons on step 4");
    else {
      await days.nth(4).click();
      await page.waitForTimeout(2500);
      const after = await plans();
      if (after.length !== 1) bad.push(`${after.length} plans after changing the day (was ${before.join(", ")}, now ${after.join(", ")})`);
      else if (after[0] === before[0]) bad.push("the plan kept its old day");
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : `window after ${took} ms; the plan moved to the new day` };
  },
});

// R41 (Peter, 1 Jan 2027): after starting a trip, "instead of going into the saved trips page, you end up on the trips
// page as if it were started - so on the map": Moje výlety jumped back to the walk started today every time.
CHECKS.push({
  id: "R41",
  said: "1 Jan 2027: after starting a trip, Moje výlety kept opening its map instead of the list.",
  title: "Moje výlety: after ← Moje výlety on the trail screen, opening Moje výlety again shows the list",
  async run() {
    const sk = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(d);
    const today = sk(new Date());
    const trip = { slug: "test-sitno", name: "Sitno", date: today, time: "8:00", driveMin: null, hikeMin: 120, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2027-01-01T10:00:00Z", offline: "none" };
    // The trail screen keeps its day without leading zeros (components/TrailMode.tsx today()).
    const onTrailDay = today.split("-").map(Number).join("-");
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip], "turuj-on-trail": { slug: "test-sitno", day: onTrailDay, memo: null } } });
    const { page } = v;
    const bad = [];
    if (!/na-trase=/.test(page.url())) bad.push("a walk started today did not reopen (it should on the first visit)");
    const back = page.locator("button:visible", { hasText: "← Moje výlety" }).first();
    if (!(await back.count())) bad.push("no ← Moje výlety on the trail screen");
    else {
      await back.click();
      await page.waitForTimeout(500);
    }
    // open() seeds storage again on every load, so the second visit is a fresh page with what the first one left behind.
    const left = await page.evaluate(() => JSON.parse(localStorage.getItem("turuj-on-trail") || "null"));
    await v.close();
    if (!left?.left) bad.push("leaving the trail screen did not note it");
    const w = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip], "turuj-on-trail": left ?? {} } });
    if (/na-trase=/.test(w.page.url())) bad.push("Moje výlety jumped back to the trail screen after leaving it");
    if (!(await w.page.locator("[data-plan-card]").count())) bad.push("no plan cards shown");
    await w.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "reopens once, then the list" };
  },
});

// R42 retired 2 Jan 2027 (newest comment wins): the plan's back arrow goes to the intro page again (R44).

// R43 (Peter, 1 Jan 2027, Mac): "the top bar things blink when scrolling up" on Moje výlety. On a computer the pill
// never hides, but the phone bar's "coming back" pop (scale + fade) still ran on it at every scroll up.
CHECKS.push({
  id: "R43",
  said: "1 Jan 2027: on a computer the top-right pill blinked every time the page was scrolled up.",
  title: "Computer: scrolling down and back up runs no animation on the top bar",
  async run() {
    const trips = Array.from({ length: 8 }, (_, i) => ({ slug: `test-${i}`, name: `Výlet ${i}`, date: "2027-06-12", time: "8:00", driveMin: 60, hikeMin: 180, start: null, sun: { lat: 48.4, lon: 18.88 }, savedAt: "2026-12-30T10:00:00Z", offline: "none" }));
    const v = await open("/ulozene", { vp: DESKTOP, storage: { "turuj-start": BA, "turuj-saved-trips": trips } });
    const { page } = v;
    await page.mouse.move(600, 500);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.__barAnims = 0;
      const bar = document.querySelector("[data-topbar]");
      const seen = new Set();
      const tick = () => {
        for (const a of document.getAnimations()) {
          const t = a.effect && a.effect.target;
          if (bar && t instanceof Element && bar.contains(t) && !seen.has(a)) {
            seen.add(a);
            window.__barAnims++;
          }
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(700);
    const n = await page.evaluate(() => window.__barAnims);
    await v.close();
    return { ok: n === 0, detail: n ? `${n} animation(s) ran on the top bar while scrolling up` : "no animation on the top bar" };
  },
});

// R44 (Peter, 1-2 Jan 2027): "when you have a trip saved, you cannot really go into its intro page... unless you search
// the trip up again"; 2 Jan: "going back takes you to the plan, which is basically the intro page, which is okay, and having
// the intro page have your plan already preloaded is good". Moje výlety -> plan -> back arrow -> intro ("Môj plán") -> plan.
CHECKS.push({
  id: "R44",
  said: "1-2 Jan 2027: a saved trip's intro page was only reachable by searching; the plan's back arrow leads there, with the plan ready.",
  title: "Saved plan: the back arrow opens the intro page, whose main button \"Môj plán\" reopens the plan; \"← Moje výlety\" there",
  async run() {
    const sk = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(d);
    const trip = { slug: TRIP, name: "Kamzík", date: sk(new Date(Date.now() + 5 * 86400000)), time: "8:00", driveMin: 10, hikeMin: 120, start: BA, sun: { lat: 48.18, lon: 17.09 }, savedAt: "2027-01-01T10:00:00Z", offline: "none" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const { page } = v;
    const bad = [];
    await page.locator("[data-plan-card]").first().getByRole("button", { name: "Zobraziť plán" }).click();
    await page.waitForURL(/\/trasa\//, { timeout: 20000 });
    await page.waitForTimeout(3000);
    const back = page.locator('button[aria-label="O výlete"]:visible').first();
    if (!(await back.count())) bad.push("no back arrow to the intro page");
    else {
      await back.click();
      await page.waitForTimeout(2000);
      const at = await page.evaluate(() => document.documentElement.dataset.planPage);
      if (at !== "info") bad.push(`the back arrow opened "${at}", not the intro page`);
      if (!(await page.locator("a:visible", { hasText: "Moje výlety" }).count())) bad.push("the intro page has no \"← Moje výlety\"");
      const mine = page.locator("button:visible", { hasText: "Môj plán" }).first();
      if (!(await mine.count())) bad.push("the intro page has no \"Môj plán\" button");
      else {
        await mine.click();
        await page.waitForTimeout(2500);
        const again = await page.evaluate(() => document.documentElement.dataset.planPage);
        if (again !== "result") bad.push(`Môj plán opened "${again}", not Váš deň`);
      }
    }
    await v.close();
    return { ok: !bad.length, detail: bad.length ? bad.join("; ") : "plan -> intro (Môj plán, ← Moje výlety) -> plan" };
  },
});

// R45 (Peter, 2 Jan 2027): on a saved plan "Zdieľať" stood alone under the card, "just small and alone": it is a row of
// the saved plan's card now, next to Moje výlety.
CHECKS.push({
  id: "R45",
  said: "2 Jan 2027: on a saved plan the share button stood alone under the card.",
  title: "Saved plan, Váš deň: Zdieľať is a row of the Uložené card, not a button on its own",
  async run() {
    const sk = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(d);
    const trip = { slug: TRIP, name: "Kamzík", date: sk(new Date(Date.now() + 5 * 86400000)), time: "8:00", driveMin: 10, hikeMin: 120, start: BA, sun: { lat: 48.18, lon: 17.09 }, savedAt: "2027-01-01T10:00:00Z", offline: "ok" };
    const v = await open("/ulozene", { storage: { "turuj-start": BA, "turuj-saved-trips": [trip] } });
    const { page } = v;
    await page.locator("[data-plan-card]").first().getByRole("button", { name: "Zobraziť plán" }).click();
    await page.waitForURL(/\/trasa\//, { timeout: 20000 });
    await page.waitForTimeout(3500);
    const inCard = await page.locator("[data-save-wrap] .divide-y button:visible", { hasText: "Zdieľať" }).count();
    const all = await page.locator("[data-save-wrap] button:visible", { hasText: "Zdieľať" }).count();
    await v.close();
    const ok = inCard === 1 && all === 1;
    return { ok, detail: ok ? "one Zdieľať row in the card" : `share rows in the card: ${inCard}, share buttons in the save block: ${all}` };
  },
});

for (const c of CHECKS) {
  if (c.retired || (ONLY.length && !ONLY.includes(c.id))) continue;
  const t0 = Date.now();
  let r;
  try {
    r = await c.run();
  } catch (err) {
    r = { ok: false, detail: `the check itself broke: ${String(err).split("\n")[0].slice(0, 200)}` };
  }
  results.push({ ...c, ...r, sec: Math.round((Date.now() - t0) / 1000) });
  console.log(`${r.ok ? (r.skipped ? "SKIP" : "ok  ") : c.soft ? "LOOK" : "FAIL"} ${c.id} ${c.title}\n      ${r.detail}`);
}
await browser.close();

const failed = results.filter((r) => !r.ok && !r.soft);
const look = results.filter((r) => !r.ok && r.soft);
const mark = (r) => (r.ok ? (r.skipped ? "⚪ skipped" : "✅ pass") : r.soft ? "🟡 look" : "❌ FAIL");
const lines = [
  `# Regression check: ${BASE}`,
  "",
  `${results.length} checks from Peter's past reports: ${results.filter((r) => r.ok).length} pass, ${failed.length} fail, ${look.length} to look at. List and history: docs/regressions.md.`,
  "",
  "| | Check | What was found | Peter said |",
  "|---|---|---|---|",
  ...results.map((r) => `| ${mark(r)} | **${r.id}** ${r.title} | ${r.detail.replace(/\|/g, "/")} | ${r.said.replace(/\|/g, "/")} |`),
  "",
];
writeFileSync(`${OUT}/report.md`, lines.join("\n"));
writeFileSync(`${OUT}/results.json`, JSON.stringify(results.map(({ id, title, said, ok, soft, skipped, detail }) => ({ id, title, said, ok, soft: !!soft, skipped: !!skipped, detail })), null, 2));
process.exit(failed.length ? 1 : 0);
