import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOLERANCE, isTripFile, loadedEnough, prunable } from "../scripts/prune-trip-assets.mjs";

describe("prune trip assets (scripts/prune-trip-assets.mjs)", () => {
  it("keeps index.json, list.json and anything that is not a trip file", () => {
    expect(isTripFile("index.json")).toBe(false);
    expect(isTripFile("list.json")).toBe(false);
    expect(isTripFile("krivan.json")).toBe(true);
    expect(isTripFile("krivan-od-auta.json")).toBe(true);
    expect(isTripFile("notes.txt")).toBe(false);
  });

  it("needs the database to hold about as many rows as there are files", () => {
    expect(loadedEnough(6493, 6493)).toBe(true);
    expect(loadedEnough(6493 - TOLERANCE, 6493)).toBe(true);
    expect(loadedEnough(6493 - TOLERANCE - 1, 6493)).toBe(false);
    expect(loadedEnough(0, 6493)).toBe(false);
    expect(loadedEnough(Number.NaN, 6493)).toBe(false);
  });

  it("deletes the trip files only when the count is confirmed", () => {
    const root = mkdtempSync(join(tmpdir(), "prune-"));
    const trips = join(root, "data", "trips");
    mkdirSync(trips, { recursive: true });
    const slugs = Array.from({ length: TOLERANCE + 10 }, (_, i) => `trip-${i}.json`);
    for (const f of ["index.json", "list.json", ...slugs]) writeFileSync(join(trips, f), "{}");
    const run = (count: string) => {
      try {
        execFileSync("node", ["scripts/prune-trip-assets.mjs", "--dir", root, "--db-count", count], { stdio: "pipe" });
        return 0;
      } catch (err) {
        return (err as { status: number }).status;
      }
    };
    expect(run("3")).toBe(1);
    expect(readdirSync(trips)).toHaveLength(slugs.length + 2);
    expect(run(String(slugs.length))).toBe(0);
    expect(readdirSync(trips).sort()).toEqual(["index.json", "list.json"]);
  });

  it("drops only the files of trips D1 holds: a new trip keeps its file (review A61)", () => {
    expect(prunable(["a.json", "b.json", "new.json"], new Set(["a", "b"]))).toEqual(["a.json", "b.json"]);
    const root = mkdtempSync(join(tmpdir(), "prune-"));
    const trips = join(root, "data", "trips");
    mkdirSync(trips, { recursive: true });
    const slugs = Array.from({ length: 5 }, (_, i) => `trip-${i}`);
    for (const f of ["index.json", "list.json", ...slugs.map((x) => `${x}.json`), "brand-new.json"]) writeFileSync(join(trips, f), "{}");
    const held = join(root, "held.txt");
    writeFileSync(held, slugs.join("\n"));
    execFileSync("node", ["scripts/prune-trip-assets.mjs", "--dir", root, "--db-slugs", held], { stdio: "pipe" });
    expect(readdirSync(trips).sort()).toEqual(["brand-new.json", "index.json", "list.json"]);
  });
});
