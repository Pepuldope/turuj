import { describe, expect, it } from "vitest";
import { cutAlong } from "./routeOverlap";

// A straight line east along 48.5° N, about 74 m per 0.001° of longitude.
const east = (from: number, to: number, lat = 48.5): [number, number][] => {
  const out: [number, number][] = [];
  for (let lon = from; lon <= to + 1e-9; lon += 0.0005) out.push([lat, +lon.toFixed(4)]);
  return out;
};

describe("cutAlong (other routes leave out the stretch they share with the picked one)", () => {
  it("drops a line that runs exactly on the picked route", () => {
    expect(cutAlong(east(17, 17.01), east(17, 17.01))).toEqual([]);
  });
  it("keeps a line far from the picked route whole", () => {
    const far = east(17, 17.01, 48.51);
    expect(cutAlong(far, east(17, 17.01))).toEqual([far]);
  });
  it("keeps only the part that leaves the picked route", () => {
    const shared = east(17, 17.005);
    const off: [number, number][] = [[48.5005, 17.0055], [48.501, 17.006], [48.502, 17.007]];
    const runs = cutAlong([...shared, ...off], east(17, 17.005));
    expect(runs).toHaveLength(1);
    expect(runs[0][0][0]).toBeGreaterThan(48.5);
    expect(runs[0].every(([lat]) => lat > 48.5001)).toBe(true);
  });
  it("splits a line that meets the picked route in the middle", () => {
    const line: [number, number][] = [[48.51, 17], [48.505, 17.002], [48.5, 17.004], [48.505, 17.006], [48.51, 17.008]];
    expect(cutAlong(line, east(17, 17.01))).toHaveLength(2);
  });
});
