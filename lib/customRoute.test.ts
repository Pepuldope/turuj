import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PathPlanner, walkMinutes, type PathData } from "@/lib/customRoute";

const data = JSON.parse(readFileSync(join(__dirname, "../public/data/paths/kamzik.json"), "utf8")) as PathData;

function planner() {
  const p = new PathPlanner(data);
  // The big car park by the Kamzík bus stop (way/30267048).
  const [x, y] = p.toXY(48.181629, 17.097724);
  p.setPark(p.nearest(x, y));
  return p;
}

const node = (p: PathPlanner, name: string) => {
  const pt = data.pts.find((q) => q.n === name);
  if (!pt) throw new Error(name);
  return p.nearest(pt.x, pt.y);
};

describe("custom route planner (Vlastná trasa)", () => {
  it("gives the same loop for the same places in any order (Peter, 22 Dec 2026)", () => {
    const p = planner();
    const set = ["Kamzík", "Posed", "Chata Ahoj"].map((n) => node(p, n));
    const a = p.loop(set);
    const b = planner().loop([set[2], set[0], set[1]]);
    const c = planner().loop([set[1], set[2], set[0]]);
    expect(a).not.toBeNull();
    expect(b!.line).toEqual(a!.line);
    expect(c!.line).toEqual(a!.line);
  });

  it("makes clean loops: no crossings, hardly walked twice, through every picked place", () => {
    const p = planner();
    for (const names of [["Kamzík", "Posed", "Chata Ahoj"], ["Posed", "Koziarka"], ["Hrubý Kolešavec"]]) {
      const set = names.map((n) => node(p, n));
      const w = p.loop(set)!;
      expect(w.cross).toBe(0);
      expect(w.round).toBeGreaterThan(0.05);
      expect(w.again).toBeLessThan(0.15 * w.len);
      for (const n of set) expect(w.nodes).toContain(n);
      expect(w.nodes[0]).toBe(p.park);
      expect(w.nodes[w.nodes.length - 1]).toBe(p.park);
    }
  });

  it("ignores a place picked twice", () => {
    const p = planner();
    const k = node(p, "Posed");
    expect(p.loop([k, k])!.line).toEqual(p.loop([k])!.line);
  });

  it("splits marked stretches by colour and keeps times in 5 minutes", () => {
    const p = planner();
    const w = p.loop(["Posed", "Koziarka"].map((n) => node(p, n)))!;
    const marked = Object.values(w.trail).reduce((a, b) => a + b, 0);
    expect(marked).toBeGreaterThan(0);
    expect(w.marked.every((m) => m.colour >= 1 && m.colour <= 4 && m.line.length >= 2)).toBe(true);
    expect(w.min % 5).toBe(0);
    expect(walkMinutes(4000, 0)).toBe(60);
  });

  it("walks one way when not going back to the car", () => {
    const p = planner();
    const k = node(p, "Koziarka");
    const w = p.oneWay([k])!;
    expect(w.nodes[w.nodes.length - 1]).toBe(k);
  });
});
