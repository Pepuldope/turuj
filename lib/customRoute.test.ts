import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { densify, EDGE_ALPINE, EDGE_ONEWAY, EDGE_STEPS, PathPlanner, walkMinutes, type PathData } from "@/lib/customRoute";

// A frozen copy of the first Kamzík path map (22 Dec 2026): the weekly build rewrites public/data/paths/, the tests need fixed places.
const data = JSON.parse(readFileSync(join(__dirname, "testdata/kamzik-paths.json"), "utf8")) as PathData;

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

// A square of paths 0-1-2-3 (1 km sides) and a diagonal 0-2, on which each test changes one thing.
function square(diagFlags?: number, extra: Partial<PathData> = {}): PathData {
  const edge = (a: number, b: number, len: number, f?: number): PathData["edges"][number] => (f ? [a, b, len, 0, [], 0, f] : [a, b, len, 0, [], 0]);
  return {
    v: 1,
    origin: { lat: 49, lon: 20 },
    nodes: [[0, 0, 800], [1000, 0, 800], [1000, 1000, 800], [0, 1000, 800]],
    edges: [edge(0, 1, 1000), edge(1, 2, 1000), edge(2, 3, 1000), edge(3, 0, 1000), edge(0, 2, 1414, diagFlags)],
    pts: [],
    ...extra,
  };
}

describe("custom route planner: one-way trails, chains, closures (overnight thread, 23 Dec 2026)", () => {
  it("walks a one-way trail only its own way (Slovenský raj gorges)", () => {
    const p = new PathPlanner(square(EDGE_ONEWAY));
    p.setPark(0);
    // 0 -> 2 may use the diagonal; 2 -> 0 must not
    expect(p.oneWay([2])!.len).toBeLessThan(1500);
    p.setPark(2);
    expect(p.oneWay([0])!.len).toBeGreaterThanOrEqual(2000);
  });

  it("keeps the one-way flag when long ways are split every 50 m", () => {
    const d = densify(square(EDGE_ONEWAY | EDGE_STEPS));
    const diag = d.edges.filter((e) => e[6]);
    expect(diag.length).toBeGreaterThan(10);
    expect(diag.every((e) => e[6] === (EDGE_ONEWAY | EDGE_STEPS))).toBe(true);
  });

  it("takes chains only when they save a lot, and counts their metres", () => {
    const p = new PathPlanner(square(EDGE_ALPINE));
    p.setPark(0);
    const w = p.oneWay([2])!;
    expect(w.alpine).toBe(0); // 1.4 km of chains cost more than 2 km of path
    const q = new PathPlanner({ ...square(EDGE_ALPINE), edges: square(EDGE_ALPINE).edges.map((e, k) => (k === 4 ? [0, 2, 500, 0, [], 0, EDGE_ALPINE] : e)) as PathData["edges"] });
    q.setPark(0);
    expect(q.oneWay([2])!.alpine).toBe(500);
  });

  it("leaves out the edges of closures in force and says a pick there is closed", () => {
    const d = square(undefined, { closures: { "tanap-sezonna-uzavera": [1, 2] } });
    const open = new PathPlanner(d);
    expect(open.closedAt(1000, 500)).toBe(false);
    const winter = new PathPlanner(d, { closedRules: ["tanap-sezonna-uzavera"] });
    expect(winter.closedAt(1000, 500)).toBe(true);
    expect(winter.closedAt(0, 500)).toBe(false);
    winter.setPark(0);
    const w = winter.oneWay([winter.nearest(1000, 1000)])!;
    expect(w.edges.size).toBeGreaterThan(0);
    // node 2 is still reached, by the diagonal
    expect(w.len).toBeLessThan(1500);
  });
});
