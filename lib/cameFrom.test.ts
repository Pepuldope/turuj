import { describe, expect, it } from "vitest";
import { arrive, cameFrom, oneStepBackIsSafe, readTrail, tripSlug, tripsOn, type Visit } from "@/lib/cameFrom";

const v = (path: string, label = path, href = path): Visit => ({ path, href, label });
const HOME = v("/", "Všetky výlety");
const PLESO = v("/trasa/popradske-pleso", "Popradské pleso");
const TOWN = v("/vylety-z/vysoke-tatry", "Okolo Vysokých Tatier");
const STRBSKE = v("/trasa/strbske-pleso", "Štrbské pleso");

/** Walks a list of [page, came by going back?] steps. */
function walk(steps: [Visit, boolean?][]): Visit[] {
  return steps.reduce<Visit[]>((trail, [here, back]) => arrive(trail, here, !!back), []);
}

describe("where the visitor came from", () => {
  it("names the trip on the town page reached from it (Peter's case)", () => {
    const trail = walk([[HOME], [PLESO], [TOWN]]);
    expect(cameFrom(trail, TOWN.path)).toEqual(PLESO);
  });

  it("names the trip on a neighbour trip reached from it", () => {
    const trail = walk([[PLESO], [STRBSKE]]);
    expect(cameFrom(trail, STRBSKE.path)?.label).toBe("Popradské pleso");
  });

  it("has nothing to name on a page opened directly", () => {
    expect(cameFrom(walk([[PLESO]]), PLESO.path)).toBeNull();
  });

  it("gives the trip its old back link again after going back to it", () => {
    const trail = walk([[HOME], [PLESO], [TOWN], [PLESO, true]]);
    expect(trail.map((x) => x.path)).toEqual(["/", "/trasa/popradske-pleso"]);
    expect(cameFrom(trail, PLESO.path)).toEqual(HOME);
  });

  it("cuts back over several pages at once", () => {
    const trail = walk([[HOME], [PLESO], [TOWN], [STRBSKE], [PLESO, true]]);
    expect(trail.map((x) => x.path)).toEqual(["/", "/trasa/popradske-pleso"]);
  });

  it("grows when the same trip is opened again by a link, not by going back", () => {
    const trail = walk([[PLESO], [STRBSKE], [PLESO]]);
    expect(cameFrom(trail, PLESO.path)).toEqual(STRBSKE);
  });

  it("going forward to a page that is not in the trail adds it", () => {
    const trail = walk([[PLESO], [TOWN], [PLESO, true], [TOWN, true]]);
    expect(cameFrom(trail, TOWN.path)?.path).toBe(PLESO.path);
  });

  it("treats a reload, a new query string and the language switch as the same page", () => {
    let trail = walk([[HOME], [PLESO]]);
    trail = arrive(trail, v("/trasa/popradske-pleso", "Popradské pleso", "/trasa/popradske-pleso?z=poprad"), false);
    expect(trail).toHaveLength(2);
    expect(trail[1].href).toBe("/trasa/popradske-pleso?z=poprad");
    trail = arrive(trail, v("/en/trasa/popradske-pleso", "Popradské pleso"), false);
    expect(trail).toHaveLength(2);
    expect(cameFrom(trail, "/en/trasa/popradske-pleso")).toEqual(HOME);
  });

  it("says nothing on a page that is not the last one visited", () => {
    expect(cameFrom(walk([[PLESO], [TOWN]]), "/ulozene")).toBeNull();
  });

  it("keeps the trail short", () => {
    const many: [Visit][] = Array.from({ length: 80 }, (_, i) => [v(`/trasa/t${i}`)]);
    expect(walk(many)).toHaveLength(30);
  });
});

describe("the trips a back link can still lead to", () => {
  it("lists trip pages only, Slovak and English alike", () => {
    const trail = walk([[HOME], [PLESO], [TOWN], [v("/en/trasa/krivan", "Kriváň")]]);
    expect(tripsOn(trail)).toEqual(["popradske-pleso", "krivan"]);
  });

  it("drops a trip once the visitor has gone back past it", () => {
    const trail = walk([[PLESO], [STRBSKE], [PLESO, true]]);
    expect(tripsOn(trail)).toEqual(["popradske-pleso"]);
  });
});

describe("the stored trail", () => {
  it("survives being written and read", () => {
    const trail = walk([[HOME], [PLESO]]);
    expect(readTrail(JSON.stringify(trail))).toEqual(trail);
  });

  it("reads anything broken as empty", () => {
    expect(readTrail(null)).toEqual([]);
    expect(readTrail("{")).toEqual([]);
    expect(readTrail('{"a":1}')).toEqual([]);
    expect(readTrail('[{"path":"https://evil.example","href":"https://evil.example","label":"x"}, null, 3]')).toEqual([]);
    expect(readTrail('[{"path":"/a","href":"//evil.example/a","label":"x"}]')).toEqual([]);
  });
});

describe("one step back in the browser's history", () => {
  const SAVED: Visit = { path: "/ulozene", href: "/ulozene", label: "Moje výlety" };

  it("is safe while the history is as long as when the visitor arrived", () => {
    const trail = arrive(arrive([], { ...PLESO, len: 3 }, false), { ...SAVED, len: 4 }, false);
    expect(oneStepBackIsSafe(trail, 4)).toBe(true);
  });

  it("is not safe once the page added an entry of its own (the trail screen, a sign-in detour)", () => {
    const trail = arrive(arrive([], { ...PLESO, len: 3 }, false), { ...SAVED, len: 4 }, false);
    expect(oneStepBackIsSafe(trail, 5)).toBe(false);
  });

  it("keeps the first arrival's length through a reload or a changed query string", () => {
    let trail = arrive(arrive([], { ...PLESO, len: 3 }, false), { ...SAVED, len: 4 }, false);
    trail = arrive(trail, { ...SAVED, href: "/ulozene?na-trase=devin", len: 5 }, false);
    expect(trail[trail.length - 1]).toMatchObject({ href: "/ulozene?na-trase=devin", len: 4 });
    expect(oneStepBackIsSafe(trail, 5)).toBe(false);
  });

  it("is not safe with a trail from before lengths were kept", () => {
    expect(oneStepBackIsSafe(arrive(arrive([], PLESO, false), SAVED, false), 2)).toBe(false);
  });
});

describe("trip pages", () => {
  it("knows a trip page, Slovak and English, and nothing else", () => {
    expect(tripSlug("/trasa/popradske-pleso")).toBe("popradske-pleso");
    expect(tripSlug("/en/trasa/popradske-pleso")).toBe("popradske-pleso");
    expect(tripSlug("/trasa/popradske-pleso/okruh")).toBeNull();
    expect(tripSlug("/ulozene")).toBeNull();
  });
});

describe("trying other routes of the same trip (Peter, 1 Dec 2026)", () => {
  const ROUTE2 = v("/trasa/popradske-pleso--z-popradu", "Popradské pleso");
  const LOOP = v("/trasa/popradske-pleso/okruh", "Popradské pleso");
  const swapTo = (trail: Visit[], here: Visit) => arrive(trail, { ...here, len: 9 }, false, true);

  it("keeps the trip list one back away however many routes were tried", () => {
    let trail = walk([[HOME], [{ ...PLESO, len: 2 }]]);
    trail = swapTo(trail, ROUTE2);
    trail = swapTo(trail, LOOP);
    trail = swapTo(trail, PLESO);
    expect(trail.map((t) => t.path)).toEqual([HOME.path, PLESO.path]);
    expect(cameFrom(trail, PLESO.path)).toEqual(HOME);
    // The history length is the first route's: the page took its place, it added no entry.
    expect(trail[1].len).toBe(2);
  });

  it("never names the page itself when the route under it is picked again", () => {
    const trail = swapTo(walk([[HOME], [PLESO], [ROUTE2]]), PLESO);
    expect(trail.map((t) => t.path)).toEqual([HOME.path, PLESO.path]);
  });
});

describe("never walking back a long chain of trips (Peter, 11 Dec 2026)", () => {
  const A = v("/trasa/a", "A");
  const B = v("/trasa/b", "B");
  const C = v("/trasa/c", "C");
  const D = v("/trasa/d", "D");

  it("goes to the trip just before, then straight to the list", () => {
    let trail = walk([[HOME], [A], [B], [C], [D]]);
    expect(cameFrom(trail, D.path)).toEqual(C);
    trail = arrive(trail, C, true);
    expect(cameFrom(trail, C.path)).toEqual(HOME);
  });

  it("goes to the town list a trip chain started from", () => {
    const trail = walk([[HOME], [PLESO], [TOWN], [A], [B], [A, true]]);
    expect(cameFrom(trail, A.path)).toEqual(TOWN);
  });

  it("still names the trip on a town page reached from it, until the visitor comes back to that page", () => {
    let trail = walk([[HOME], [PLESO], [TOWN]]);
    expect(cameFrom(trail, TOWN.path)).toEqual(PLESO);
    trail = walk([[HOME], [PLESO], [TOWN], [A], [TOWN, true]]);
    expect(cameFrom(trail, TOWN.path)).toEqual(HOME);
  });

  it("keeps the old step back when there is no list under the trips", () => {
    const trail = walk([[A], [B], [C], [B, true]]);
    expect(cameFrom(trail, B.path)).toEqual(A);
  });
});
