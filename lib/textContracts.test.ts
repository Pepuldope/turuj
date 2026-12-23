// Strings that two sides must spell the same, with no type to hold them together (outside review A40,
// 6 Dec 2026): the service worker (public/sw.js, plain JS) and the app, the root layout and the
// Worker's lang rewrite, and every Slovak page and its /en twin.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { tripCacheName } from "@/lib/savedTrips";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const sw = read("public/sw.js");

describe("service worker and app agree", () => {
  it("on the trip cache name", () => {
    const prefix = /const CACHE_PREFIX = "([^"]+)";/.exec(sw)?.[1];
    expect(prefix).toBeTruthy();
    expect(tripCacheName("krivan")).toBe(`${prefix}krivan`);
  });

  it("on the message types of an offline copy", () => {
    const app = read("lib/offlineCopy.ts");
    expect(sw).toContain(`msg.type !== "CACHE_TRIP"`);
    expect(app).toContain(`type: "CACHE_TRIP"`);
    for (const type of ["PROGRESS", "DONE"]) {
      expect(sw).toContain(`type: "${type}"`);
      expect(app).toContain(`msg.type === "${type}"`);
    }
  });

  it("on what a build file's address looks like", () => {
    const pattern = (src: string) => /const ASSET = (\/.+\/g);/.exec(src)?.[1];
    expect(pattern(sw)).toBeTruthy();
    expect(pattern(sw)).toBe(pattern(read("lib/pageAssets.ts")));
  });

  it("on the address of a trip page, Slovak and English", () => {
    const src = /\/\^\(\?:\\\/en\)\?\\\/trasa\\\/\(\[\^\/\?#\]\+\)\//.exec(sw)?.[0];
    expect(src).toBeTruthy();
    const re = new RegExp(src!.slice(1, -1));
    expect(re.exec("/trasa/krivan")?.[1]).toBe("krivan");
    expect(re.exec("/en/trasa/krivan")?.[1]).toBe("krivan");
  });
});

describe("the Worker's lang rewrite", () => {
  it("finds the root layout's lang", () => {
    expect(read("app/layout.tsx")).toMatch(/lang="sk"/);
    const worker = read("worker.ts");
    expect(worker).toContain(`const SK_HTML = /(<html\\b[^>]*?) lang="sk"/;`);
    const re = /(<html\b[^>]*?) lang="sk"/;
    expect(re.test(`<html data-dpl-id="x" lang="sk" class="a">`)).toBe(true);
  });
});

/** Pages kept in Slovak on purpose (search hubs, `english: false` in their metadata). */
const SLOVAK_ONLY = ["vylety", "vylety/[hub]", "vylety/[hub]/[theme]"];

function pages(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...pages(p));
    else if (name === "page.tsx") out.push(relative(join(root, "app"), dir).replace(/\\/g, "/"));
  }
  return out;
}

describe("every page has an /en twin", () => {
  const all = pages(join(root, "app"));
  const slovak = all.filter((p) => p !== "en" && !p.startsWith("en/") && !p.startsWith("api/"));
  const english = new Set(all.filter((p) => p === "en" || p.startsWith("en/")).map((p) => (p === "en" ? "" : p.slice(3))));

  it.each(slovak)("/%s", (page) => {
    if (SLOVAK_ONLY.includes(page)) return;
    expect(english.has(page), `app/en/${page}/page.tsx is missing`).toBe(true);
  });

  it("the Slovak-only pages say so in their metadata", () => {
    expect(read("app/vylety/page.tsx")).toContain("english: false");
    expect(read("components/HubView.tsx")).toContain("english: false");
  });
});
