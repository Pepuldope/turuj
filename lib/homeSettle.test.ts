import { describe, expect, it } from "vitest";
import { HOME_WAIT_CLASS, HOME_WAIT_MAX_MS, HOME_WAIT_SCRIPT, showSettledHome } from "@/lib/homeSettle";

/** Runs the home's inline script against a made-up window; returns the <html> classes and the failsafe timer. */
function run({ keys = [] as string[], app = false, blocked = false } = {}) {
  const classes = new Set<string>();
  const timers: { fn: () => void; ms: number }[] = [];
  const storage = { length: keys.length, key: (i: number) => keys[i] ?? null };
  const win = {
    TurujApp: app ? { call: () => Promise.resolve() } : undefined,
    get localStorage() {
      if (blocked) throw new Error("blocked");
      return storage;
    },
    setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms }),
  };
  const doc = { documentElement: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } } };
  new Function("window", "document", HOME_WAIT_SCRIPT)(win, doc);
  return { classes, timers };
}

describe("home waits until it has settled (Peter 31 Dec 2026: ghost taps and odd pages when opening the app)", () => {
  it("waits in the iPhone app and on a phone that keeps something of ours", () => {
    expect(run({ app: true }).classes.has(HOME_WAIT_CLASS)).toBe(true);
    expect(run({ keys: ["other", "turuj-saved-trips"] }).classes.has(HOME_WAIT_CLASS)).toBe(true);
  });
  it("shows a first-time visitor the built page at once", () => {
    expect(run().classes.size).toBe(0);
    expect(run({ keys: ["umami.disabled"] }).classes.size).toBe(0);
  });
  it("never waits longer than the longest wait", () => {
    const { classes, timers } = run({ app: true });
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(HOME_WAIT_MAX_MS);
    timers[0].fn();
    expect(classes.has(HOME_WAIT_CLASS)).toBe(false);
  });
  it("does nothing when storage is blocked", () => {
    expect(run({ blocked: true }).classes.size).toBe(0);
  });
  it("shows the settled home two frames later, and a cancel stops it", () => {
    const frames: (() => void)[] = [];
    const g = globalThis as unknown as { requestAnimationFrame: (f: () => void) => number; cancelAnimationFrame: (n: number) => void };
    const [raf, caf] = [g.requestAnimationFrame, g.cancelAnimationFrame];
    g.requestAnimationFrame = (f) => frames.push(f);
    g.cancelAnimationFrame = (n) => (frames[n - 1] = () => {});
    try {
      const removed: string[] = [];
      showSettledHome({ classList: { remove: (c) => removed.push(c) } });
      frames[0]();
      expect(removed).toEqual([]);
      frames[1]();
      expect(removed).toEqual([HOME_WAIT_CLASS]);
      const late: string[] = [];
      const cancel = showSettledHome({ classList: { remove: (c) => late.push(c) } });
      cancel();
      frames[2]();
      expect(late).toEqual([]);
    } finally {
      g.requestAnimationFrame = raf;
      g.cancelAnimationFrame = caf;
    }
  });
});
