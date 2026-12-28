// Device check (Peter, 26 Dec 2026): every page on the screens people really use (scripts/devices.mjs: phones,
// the iPhone app, foldables, iPads both ways round, laptops, monitors), looking for what the custom route page got
// wrong on the phone on 24 Dec 2026: a bottom bar that wasn't at the bottom, tops of things cut off, the next-step
// button only at the end of the list, things you can't scroll to, text against the screen edge, things under
// the iPhone's clock or home bar. Runs against a running site:
//
//   node scripts/device-check.mjs http://localhost:3000                 (all screens, all pages)
//   node scripts/device-check.mjs http://localhost:3000 --core          (one or two screens per kind: preview.yml)
//   node scripts/device-check.mjs http://localhost:3000 --shots         (also a screenshot of every page on every screen)
//   node scripts/device-check.mjs http://localhost:3000 --only=phone    (one group, or a page: --page=custom-route)
//
// Writes device-check/report.md (+ report.json) and a screenshot of each page with a problem; exits 1 on any problem.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { DEVICES } from "./devices.mjs";

const args = process.argv.slice(2);
const BASE = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3000").replace(/\/$/, "");
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const OUT = "device-check";
mkdirSync(`${OUT}/shots`, { recursive: true });

const TRIP = "kamzik";
const BA = { lat: 48.1486, lon: 17.1077, label: "Bratislava" };
// A saved custom route on Kamzík (TV tower and back), so its overview step opens with ?r=0.
const CUSTOM = [
  {
    place: TRIP,
    placeName: "Kamzík",
    mode: "car",
    start: [17.0937, 48.1797],
    points: [[17.0946, 48.1826]],
    closed: true,
    min: 40,
    m: 2400,
    savedAt: new Date().toISOString(),
  },
];
function savedTrips(n) {
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return Array.from({ length: n }, (_, i) => ({
    slug: TRIP,
    name: i % 2 ? "Kamzík cez Lesopark a Železnú studienku" : "Kamzík",
    date: day,
    time: "08:00",
    start: BA,
    driveMin: 12,
    hikeMin: 95,
    withKids: i % 2 === 1,
    sun: { lat: 48.18, lon: 17.09 },
    stops: [],
    savedAt: new Date().toISOString(),
    offline: "ok",
  }));
}
const STORAGE = { "turuj-start": BA, "turuj-saved-trips": savedTrips(4), "turuj-custom-routes": CUSTOM };

/** Runs in the page: click the first visible button or link whose text matches. */
const clickText = async (page, re) => {
  const loc = page.locator("button, a").filter({ hasText: re });
  for (let i = 0; i < (await loc.count()); i++) {
    if (await loc.nth(i).isVisible()) {
      await loc.nth(i).click();
      await page.waitForTimeout(1200);
      return true;
    }
  }
  return false;
};

// `step` = a step page: its next-step button has to be on the screen without scrolling (custom route, 24 Dec).
const PAGES = [
  { id: "home", path: "/", core: true },
  { id: "home-en", path: "/en" },
  { id: "trip-intro", path: `/trasa/${TRIP}`, core: true },
  ...[1, 2, 3, 4].map((n) => ({ id: `trip-step-${n}`, path: `/trasa/${TRIP}#krok-${n}`, step: true, core: true })),
  { id: "trip-step-5", path: `/trasa/${TRIP}#krok-5`, core: true },
  { id: "trip-step-2-en", path: `/en/trasa/${TRIP}#krok-2`, step: true },
  { id: "custom-start", path: `/trasa/${TRIP}/vlastna`, step: true, core: true },
  {
    id: "custom-route",
    path: `/trasa/${TRIP}/vlastna?r=0`,
    step: true,
    core: true,
    act: async (page) => clickText(page, /^‹?\s*Späť$/),
  },
  { id: "custom-done", path: `/trasa/${TRIP}/vlastna?r=0`, step: true, core: true },
  { id: "custom-en", path: `/en/trasa/${TRIP}/vlastna`, step: true },
  { id: "routes", path: `/trasa/${TRIP}/cesty`, core: true },
  { id: "round", path: `/trasa/${TRIP}/okruh` },
  { id: "saved", path: "/ulozene", core: true },
  { id: "saved-en", path: "/en/ulozene" },
  { id: "settings", path: "/nastavenia" },
  { id: "settings-en", path: "/en/nastavenia" },
  { id: "notifications", path: "/nastavenia/upozornenia" },
  { id: "notifications-en", path: "/en/nastavenia/upozornenia" },
  { id: "towns", path: "/vylety-z" },
  { id: "town", path: "/vylety-z/poprad", core: true },
  { id: "spring", path: "/tipy/jarne-prazdniny" },
  { id: "spring-en", path: "/en/tipy/jarne-prazdniny" },
  { id: "closures", path: "/uzavery" },
  { id: "closures-tanap", path: "/uzavery/tanap" },
  { id: "app", path: "/aplikacia" },
  { id: "plus", path: "/plus" },
  { id: "faq", path: "/caste-otazky" },
  { id: "about", path: "/o-nas" },
  { id: "how", path: "/ako-to-funguje" },
  { id: "terms", path: "/podmienky" },
  { id: "privacy", path: "/sukromie" },
  { id: "sources", path: "/zdroje" },
  { id: "contact", path: "/napiste-nam" },
  { id: "report-bug", path: "/nahlasit-chybu" },
  { id: "send-photo", path: "/poslat-fotku" },
  { id: "accessibility", path: "/pristupnost" },
  { id: "notice", path: "/upozornenie" },
  { id: "not-found", path: "/tato-stranka-neexistuje" },
];

/** Runs in the page: everything a person can't see or reach. */
function findProblems({ insets, step }) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const out = [];
  const add = (kind, el, detail) => out.push({ kind, el: el ? label(el) : "", detail });
  function label(el) {
    const t = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("alt") || el.getAttribute("placeholder") || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 50);
    return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}> "${t}"`;
  }
  const css = (e) => getComputedStyle(e);
  const inMap = (el) => !!el.closest(".maplibregl-map, .maplibregl-ctrl, [data-map-box]");
  const hidden = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const s = css(e);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return true;
      if (e !== el && (e.getAttribute("aria-hidden") === "true" || e.hasAttribute("inert"))) return true;
      if (e.tagName === "DETAILS" && !e.open && e !== el && !el.closest("summary")) return true;
      if (e.tagName === "DIALOG" && !e.open) return true;
    }
    return false;
  };
  const scrolls = (e, axis) => {
    const s = css(e);
    const o = axis === "y" ? s.overflowY : s.overflowX;
    return (o === "auto" || o === "scroll") && (axis === "y" ? e.scrollHeight > e.clientHeight + 1 : e.scrollWidth > e.clientWidth + 1);
  };
  const clips = (e, axis) => {
    const o = axis === "y" ? css(e).overflowY : css(e).overflowX;
    return o !== "visible";
  };
  const fixedIn = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) if (css(e).position === "fixed") return e;
    return null;
  };
  // The bottom bars dip 10 px into the 34 px home-bar strip on purpose (pb: env(safe-area-inset-bottom) - 10px);
  // the home bar's line itself is the bottom ~14 px. A button there is the problem.
  const HOME_LINE = 14;
  const isRoot = (e) => e === document.body || e === document.documentElement;

  // Fixed bars along the top and bottom (site top bar, step bar, bottom button bar): content has to fit between them.
  const bars = [...document.querySelectorAll("body *")].filter((e) => {
    const s = css(e);
    if (s.position !== "fixed" && s.position !== "sticky") return false;
    if (hidden(e) || inMap(e)) return false;
    const r = e.getBoundingClientRect();
    if (r.width < vw * 0.6 || r.height < 8 || r.height > vh * 0.45) return false;
    // A sticky row counts only while it is stuck to the top or bottom of the screen.
    if (s.position === "sticky") {
      const atTop = s.top !== "auto" && Math.abs(r.top - parseFloat(s.top)) <= 1;
      const atBottom = s.bottom !== "auto" && Math.abs(vh - r.bottom - parseFloat(s.bottom)) <= 1;
      if (!atTop && !atBottom) return false;
    }
    return s.pointerEvents !== "none";
  });
  let top = insets?.top ?? 0;
  let bottom = vh - (insets?.bottom ?? 0);
  for (const b of bars) {
    const r = b.getBoundingClientRect();
    if (r.top < vh / 3 && r.bottom > 0) top = Math.max(top, r.bottom);
    else if (r.bottom > (vh * 2) / 3 && r.top < vh) bottom = Math.min(bottom, r.top);
  }

  // 1. Fixed bars that don't sit on the screen (custom route, 24 Dec: the bottom bar went to the end of the list).
  for (const b of document.querySelectorAll("body *")) {
    if (css(b).position !== "fixed" || hidden(b) || inMap(b)) continue;
    const r = b.getBoundingClientRect();
    if (r.width < 40 || r.height < 20) continue;
    // A sheet pulled down on purpose shows its top; only a bar that should be whole is judged.
    if (r.height > vh * 0.45) continue;
    const off = Math.max(0, r.bottom - vh, -r.top, r.right - vw, -r.left);
    if (off > 2 && r.top < vh && r.bottom > 0) add("bar-off-screen", b, `${Math.round(off)} px of a fixed bar is off the screen`);
  }

  const items = [...document.querySelectorAll("a, button, h1, h2, h3, p, li, label, input, select, textarea, img, summary, [role=button], [role=switch]")].filter(
    (el) => {
      if (inMap(el) || hidden(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 4 && r.height >= 4;
    },
  );

  let n = { reach: 0, clip: 0, edge: 0, side: 0, notch: 0, home: 0 };
  for (const el of items) {
    const r = el.getBoundingClientRect();
    // Skip children of something already listed (a button's own <p>), so one thing is one row.
    if (el.parentElement?.closest("a, button, label, summary, [role=button]")) continue;

    // 2. Cut off by a box that hides what sticks out (24 Dec: "tops of the bottom part are being cut off").
    if (n.clip < 6) {
      // Past a box that scrolls one way, the thing is reachable that way: only the other way still counts.
      let freeX = false;
      let freeY = false;
      for (let e = el.parentElement; e && !isRoot(e); e = e.parentElement) {
        const c = e.getBoundingClientRect();
        let cut = 0;
        if (scrolls(e, "y")) freeY = true;
        if (scrolls(e, "x")) freeX = true;
        if (!freeY && clips(e, "y")) cut = Math.max(cut, c.top - r.top, r.bottom - c.bottom);
        if (!freeX && clips(e, "x")) cut = Math.max(cut, c.left - r.left, r.right - c.right);
        const meets = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 2 && Math.min(r.right, c.right) - Math.max(r.left, c.left) > 2;
        // Fully outside = folded away on purpose (closed drop-downs, the other slides of a slider).
        if (cut > 4 && meets) {
          add("cut-off", el, `${Math.round(cut)} px hidden by ${label(e)}`);
          n.clip++;
          break;
        }
        if (!meets) break;
      }
    }

    // 3. Off the side of the screen with no way to scroll to it (body hides sideways overflow, so nothing shows it).
    let sideScroller = null;
    for (let e = el.parentElement; e && !isRoot(e); e = e.parentElement) if (scrolls(e, "x")) { sideScroller = e; break; }
    if (!sideScroller && n.side < 6 && (r.right > vw + 2 || r.left < -2) && r.right > 0 && r.left < vw) {
      add("off-the-side", el, `${Math.round(Math.max(r.right - vw, -r.left))} px past the edge of a ${vw} px screen`);
      n.side++;
    }

    // 4. Text right against the screen edge (margins).
    if (!sideScroller && n.edge < 6 && !el.matches("img, input, select, textarea")) {
      const range = document.createRange();
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.textContent.trim()) continue;
        range.selectNodeContents(t);
        const tr = range.getBoundingClientRect();
        if (tr.width < 1) continue;
        // Text cut with "…" inside its own box: only the part that shows counts.
        let { left, right } = tr;
        for (let e = el; e && !isRoot(e); e = e.parentElement) {
          if (css(e).overflowX === "visible") continue;
          const c = e.getBoundingClientRect();
          left = Math.max(left, c.left);
          right = Math.min(right, c.right);
        }
        const gap = Math.min(left, vw - right);
        if (gap < 8 && right > 0 && left < vw) {
          add("no-margin", el, `text ${Math.round(gap)} px from the screen edge`);
          n.edge++;
          break;
        }
      }
    }

    // 5. Can it be scrolled into the space between the bars? (24 Dec: things only reachable by luck, or never.)
    const fx = fixedIn(el);
    let scroller = null;
    for (let e = el.parentElement; e && !isRoot(e); e = e.parentElement) {
      if (scrolls(e, "y")) { scroller = e; break; }
      if (e === fx) break;
    }
    const inBar = bars.some((b) => b.contains(el));
    if (n.reach < 8) {
      let ok;
      let why = "";
      if (inBar && !scroller) {
        ok = r.top >= -1 && r.bottom <= vh + 1;
        why = "in a bar along the top or bottom";
      } else if (scroller) {
        const c = scroller.getBoundingClientRect();
        const vt = Math.max(c.top, fx ? 0 : top);
        const vb = Math.min(c.bottom, fx ? vh : bottom);
        const cur = scroller.scrollTop;
        const max = scroller.scrollHeight - scroller.clientHeight;
        const h = Math.min(r.height, vb - vt);
        const lo = r.top + cur + h - vb;
        const hi = r.top + cur - vt;
        ok = vb - vt > 20 && Math.max(lo, 0) <= Math.min(hi, max) + 1;
        why = `inside ${label(scroller)}, its visible part ${Math.round(vt)}-${Math.round(vb)} px`;
      } else if (fx) {
        const bar = bars.includes(fx) || bars.some((b) => b.contains(el));
        ok = r.top >= -1 && r.bottom <= vh + 1;
        // A fixed panel taller than the screen without its own scrolling: the rest is gone.
        if (!ok && !bar && fx.getBoundingClientRect().height > vh * 0.45 && fx.getBoundingClientRect().top >= vh * 0.5) ok = true; // pulled-down sheet
        why = "in a fixed panel that doesn't scroll";
      } else {
        const cur = window.scrollY;
        const max = document.documentElement.scrollHeight - vh;
        // A photo may run under the clock and the home bar (edge to edge on purpose).
        const t0 = el.matches("img") ? Math.max(0, top - (insets?.top ?? 0)) : top;
        const h = Math.min(r.height, bottom - t0);
        const lo = r.top + cur + h - bottom;
        const hi = r.top + cur - t0;
        ok = Math.max(lo, 0) <= Math.min(hi, max) + 1;
        why = `page scrolls 0-${Math.round(max)} px, free space between the bars ${Math.round(top)}-${Math.round(bottom)} px`;
      }
      if (!ok) {
        add("cant-reach", el, `can't be scrolled fully into view (${why})`);
        n.reach++;
      }
    }

    // 6. The iPhone app: nothing under the clock when the page is at its top, no button under the home bar.
    if (insets && n.notch < 4 && window.scrollY < 2 && insets.top && r.top < insets.top - 2 && r.bottom > 2 && !el.matches("img")) {
      add("under-clock", el, `starts ${Math.round(r.top)} px from the top, the clock takes ${insets.top} px`);
      n.notch++;
    }
    if (insets && n.home < 4 && insets.bottom && fx && el.matches("a, button, input, [role=button]") && r.bottom > vh - HOME_LINE && r.top < vh) {
      add("under-home-bar", el, `ends ${Math.round(vh - r.bottom)} px from the bottom, on the home bar line`);
      n.home++;
    }
  }

  // 8. Text or buttons painted over by something else (a heading running under the menu buttons). Checked where the
  // two boxes meet: whatever is on top there must belong to the same thing.
  let covered = 0;
  const texty = items.filter((el) => el.matches("a, button, h1, h2, h3, p, label, summary, [role=button]") && (el.textContent || "").trim());
  for (const el of texty) {
    if (covered >= 6) break;
    const range = document.createRange();
    for (const t of el.childNodes) {
      if (t.nodeType !== 3 || !t.textContent.trim()) continue;
      range.selectNodeContents(t);
      for (const tr of range.getClientRects()) {
        if (tr.width < 4 || tr.bottom < 0 || tr.top > vh || tr.right < 0 || tr.left > vw) continue;
        // Five points along the line of text.
        for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          const x = tr.left + tr.width * fx;
          const y = tr.top + tr.height / 2;
          if (x < 0 || x >= vw || y < 0 || y >= vh) continue;
          const hit = document.elementFromPoint(x, y);
          if (!hit || el.contains(hit) || hit.contains(el)) continue;
          if (inMap(hit) && inMap(el)) continue;
          // Something see-through on top (a fade, an empty wrapper) doesn't hide the text; a button or text does.
          const over = hit.closest("a, button, input, select, label, [role=button], h1, h2, h3, p, img, svg");
          if (!over || over.contains(el) || el.contains(over)) continue;
          // Under a floating bar or pill: scrolling brings it out (the reach check judges that), unless the
          // thing on top is pinned at the top and this text sits there too with the page at its top.
          const pinned = fixedIn(over) || (() => {
            for (let e = over; e && !isRoot(e); e = e.parentElement) if (css(e).position === "sticky") return e;
            return null;
          })();
          if (pinned && !fixedIn(el)) {
            const pr = pinned.getBoundingClientRect();
            if (!(pr.top < vh / 3 && window.scrollY < 2)) continue;
          }
          add("covered", el, `text covered by ${label(over)} at ${Math.round(x)},${Math.round(y)}`);
          covered++;
          break;
        }
        if (covered && out[out.length - 1]?.el === label(el)) break;
      }
      if (covered && out[out.length - 1]?.el === label(el)) break;
    }
  }

  // 7. Step pages: the button to the next step is on the screen without scrolling (24 Dec: it was at the end of the list).
  if (step) {
    const next = [...document.querySelectorAll("a, button")].filter((b) => !hidden(b) && /^(Ďalej|Uložiť:|Naplánovať deň|Next|Save:|Plan the day)/.test((b.textContent || "").trim()));
    const onScreen = next.filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.top >= 0 && r.bottom <= vh - (insets?.bottom ? HOME_LINE : 0) + 1;
    });
    // And some of the step itself shows on the first screen, not only its bars and its map (26 Dec 2026: sideways
    // phones and open foldables showed header + map + bottom bar and nothing to choose until you scrolled).
    const pinnedUp = (el) => {
      for (let e = el; e && !isRoot(e); e = e.parentElement) if (["fixed", "sticky"].includes(css(e).position)) return true;
      return false;
    };
    // Any line of the step's own text, whole, in the free space (rows are often spans, not paragraphs).
    let seen = 0;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const line = document.createRange();
    for (let t = walk.nextNode(); t && !seen; t = walk.nextNode()) {
      if (t.textContent.trim().length < 3) continue;
      const el = t.parentElement;
      if (!el || inMap(el) || pinnedUp(el) || hidden(el)) continue;
      line.selectNodeContents(t);
      for (const r of line.getClientRects()) {
        if (r.width > 4 && r.top >= top - 1 && r.bottom <= bottom + 1 && r.left >= 0 && r.right <= vw) {
          seen++;
          break;
        }
      }
    }
    if (!seen) add("step-not-on-screen", null, `nothing of the step between the bars and the map (free space ${Math.round(top)}-${Math.round(bottom)} px of ${vh})`);
    if (next.length && !onScreen.length) add("next-not-on-screen", next[0], `next-step button at ${Math.round(next[0].getBoundingClientRect().top)} px on a ${vh} px screen`);
  }
  return out;
}

const devices = DEVICES.filter((d) => (flag("core") ? d.core : true)).filter((d) => !opt("only") || d.group === opt("only"));
const pages = PAGES.filter((p) => (flag("core") ? p.core : true)).filter((p) => !opt("page") || p.id === opt("page"));
const browser = await chromium.launch();
const rows = [];
const started = Date.now();

async function runDevice(d) {
  const ctx = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    isMobile: d.mobile,
    hasTouch: d.mobile,
    serviceWorkers: "block",
    locale: "sk-SK",
  });
  await ctx.route(/umami|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));
  // No map tiles in a test: an empty map style keeps the map box, its size and its controls.
  await ctx.route(/openfreemap\.org\/(?!styles)/, (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route(/openfreemap\.org\/styles/, (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#e8ecd8" } }] }) }),
  );
  await ctx.addInitScript((s) => {
    try {
      for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // Storage blocked: the page starts empty.
    }
  }, STORAGE);
  for (const p of pages) {
    const page = await ctx.newPage();
    if (d.insets) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: d.insets.top, bottom: d.insets.bottom, left: 0, right: 0 } }).catch(() => {});
    }
    const row = { device: d.name, soft: !!d.soft, group: d.group, size: `${d.width}x${d.height}`, page: p.id, path: p.path, problems: [] };
    try {
      await page.goto(BASE + p.path, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(2200);
      if (p.act) await p.act(page);
      row.problems = await page.evaluate(findProblems, { insets: d.insets ?? null, step: !!p.step });
      const file = `${OUT}/shots/${d.group}-${d.width}x${d.height}-${p.id}.png`;
      if (row.problems.length || flag("shots")) {
        await page.screenshot({ path: file });
        row.shot = file;
      }
    } catch (err) {
      row.problems.push({ kind: "load", el: "", detail: String(err).slice(0, 200) });
    }
    rows.push(row);
    await page.close();
  }
  await ctx.close();
}

// A few screens at once: the runner has few cores, more only queue up.
const queue = [...devices];
await Promise.all(
  Array.from({ length: Number(opt("jobs") ?? 3) }, async () => {
    while (queue.length) await runDevice(queue.shift());
  }),
);
await browser.close();

const bad = rows.filter((r) => r.problems.length && !r.soft);
const look = rows.filter((r) => r.problems.length && r.soft);
const kinds = {};
for (const r of bad) for (const p of r.problems) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
const lines = [
  `# Device check: ${BASE}`,
  "",
  `${devices.length} screens × ${pages.length} pages = ${rows.length} page loads in ${Math.round((Date.now() - started) / 1000)} s; ${bad.length} with problems${look.length ? `, ${look.length} to look at (known, see scripts/devices.mjs)` : ""}.`,
  "",
  Object.keys(kinds).length ? `Problems by kind: ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(", ")}` : "No problems found.",
  "",
];
for (const r of [...bad, ...look]) {
  lines.push(`## ${r.soft ? "🟡 to look at: " : ""}${r.device} (${r.size}) · ${r.page} \`${r.path}\``);
  for (const p of r.problems) lines.push(`- **${p.kind}** ${p.el} ${p.detail}`);
  if (r.shot) lines.push(`- screenshot: ${r.shot}`);
  lines.push("");
}
writeFileSync(`${OUT}/report.md`, lines.join("\n"));
writeFileSync(`${OUT}/report.json`, JSON.stringify(rows, null, 1));
console.log(lines.slice(0, 6).join("\n"));
process.exit(bad.length ? 1 : 0);
