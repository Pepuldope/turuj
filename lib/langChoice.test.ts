import { describe, expect, it } from "vitest";
import { LANG_KEY, LANG_SCRIPT } from "@/lib/langChoice";

/** Runs the <head> script against a made-up window; returns where it sent the page (null = stayed). */
function run(path: string, { stored = "en" as string | null, app = true, standalone = false, search = "", hash = "" } = {}) {
  let went: string | null = null;
  const win = {
    TurujApp: app ? { call: () => Promise.resolve() } : undefined,
    navigator: { standalone },
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: (k: string) => (k === LANG_KEY ? stored : null) },
    location: { pathname: path, search, hash, replace: (to: string) => (went = to) },
  };
  new Function("window", LANG_SCRIPT)(win);
  return went;
}

describe("remembered language (Peter 27 Dec 2026: English is lost after closing the app)", () => {
  it("opens the app's Slovak start page in English when English was picked", () => {
    expect(run("/", { search: "?utm_source=ios" })).toBe("/en?utm_source=ios");
    expect(run("/ulozene", { search: "?otvorit=sitno" })).toBe("/en/ulozene?otvorit=sitno");
    expect(run("/trasa/krivan", { hash: "#krok-2" })).toBe("/en/trasa/krivan#krok-2");
  });
  it("works for the home screen icon too", () => {
    expect(run("/", { app: false, standalone: true })).toBe("/en");
  });
  it("leaves English pages, Slovak picks and browser tabs alone", () => {
    expect(run("/en/trasa/krivan")).toBeNull();
    expect(run("/en")).toBeNull();
    expect(run("/", { stored: "sk" })).toBeNull();
    expect(run("/", { stored: null })).toBeNull();
    expect(run("/", { app: false })).toBeNull();
  });
  it("never moves files or the site's own calls", () => {
    expect(run("/api/sync")).toBeNull();
    expect(run("/data/home-list.json")).toBeNull();
    expect(run("/manifest.json")).toBeNull();
  });
  it("does nothing when storage is blocked", () => {
    const win = { navigator: {}, TurujApp: {}, get localStorage(): never { throw new Error("blocked"); }, location: { pathname: "/" } };
    expect(() => new Function("window", LANG_SCRIPT)(win)).not.toThrow();
  });
});
