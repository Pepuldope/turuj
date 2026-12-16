import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** A stub window whose listeners can be fired by hand: touch() is a person's tap (isTrusted) or a script's. */
function stubWindow(extra: Record<string, unknown>) {
  const listeners = new Map<string, ((e: Event) => void)[]>();
  const win = {
    ...extra,
    addEventListener: (type: string, fn: (e: Event) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: (e: Event) => void) => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)),
  };
  vi.stubGlobal("window", win);
  return (isTrusted = true) => (listeners.get("pointerdown") ?? []).slice().forEach((fn) => fn({ isTrusted } as Event));
}

async function setup() {
  const sent: [string, Record<string, unknown> | undefined][] = [];
  vi.stubGlobal("window", { umami: { track: (n: string, d?: Record<string, unknown>) => sent.push([n, d]) }, location: { host: "localhost", pathname: "/" } });
  vi.stubGlobal("navigator", { webdriver: false, sendBeacon: () => true });
  vi.stubGlobal("localStorage", { getItem: () => null });
  const { track } = await import("./analytics");
  return { sent, track };
}

describe("plan_commit", () => {
  it("counts a trail once per page load, whatever the person does with it", async () => {
    const { sent, track } = await setup();
    track("trip_saved", { trail: "krivan", took: "0-2 min" });
    track("share_sent", { trail: "krivan", how: "copy" });
    track("nav_open", { app: "google", trail: "krivan" });
    track("gpx_download", { trail: "sitno" });
    track("trip_open", { trail: "rozsutec" });
    const commits = sent.filter(([n]) => n === "plan_commit").map(([, d]) => [d?.trail, d?.via]);
    expect(commits).toEqual([
      ["krivan", "save"],
      ["sitno", "gpx"],
    ]);
  });

  it("holds events until Umami's script has loaded", async () => {
    vi.useFakeTimers();
    const { sent, track } = await setup();
    const umami = (window as unknown as { umami: unknown }).umami;
    (window as unknown as { umami?: unknown }).umami = undefined;
    track("shared_open", { trail: "krivan" });
    expect(sent).toEqual([]);
    (window as unknown as { umami?: unknown }).umami = umami;
    vi.advanceTimersByTime(600);
    expect(sent.map(([n]) => n)).toEqual(["shared_open"]);
    vi.useRealTimers();
  });
});

describe("use day and list_empty", () => {
  it("marks the day as used once per page load, by a trip view or a save", async () => {
    const beacons: string[] = [];
    const touch = stubWindow({ umami: { track: () => {} }, location: { host: "turuj.sk", pathname: "/" } });
    vi.stubGlobal("navigator", { webdriver: false, sendBeacon: (url: string) => (beacons.push(url), true) });
    vi.stubGlobal("localStorage", { getItem: () => null });
    const { track } = await import("./analytics");
    track("start_set", { how: "gps" });
    touch();
    expect(beacons.filter((u) => u.includes("used=1"))).toEqual([]);
    track("trip_open", { trail: "a" });
    track("trip_saved", { trail: "a" });
    expect(beacons.filter((u) => u.includes("used=1"))).toEqual(["/api/visit?used=1"]);
  });

  it("counts nothing of ours until a person touches the page (14 Dec 2026 crawlers)", async () => {
    const beacons: string[] = [];
    const touch = stubWindow({ umami: { track: () => {} }, location: { host: "turuj.sk", pathname: "/" } });
    vi.stubGlobal("navigator", { webdriver: false, sendBeacon: (url: string) => (beacons.push(url), true) });
    vi.stubGlobal("localStorage", { getItem: () => null });
    const { track } = await import("./analytics");
    track("trip_open", { trail: "a" });
    touch(false); // a script's made-up click
    expect(beacons).toEqual([]);
    touch();
    expect(beacons).toEqual(["/api/event", "/api/visit?used=1"]);
  });

  it("adds trip pages opened and started trips to our own totals, without the trail", async () => {
    const kept: string[] = [];
    const touch = stubWindow({ umami: { track: () => {} }, location: { host: "turuj.sk", pathname: "/" } });
    vi.stubGlobal("navigator", { webdriver: false, sendBeacon: (url: string, body?: string) => (url === "/api/event" && kept.push(body ?? ""), true) });
    vi.stubGlobal("localStorage", { getItem: () => null });
    const { track } = await import("./analytics");
    touch();
    track("trip_open", { trail: "krivan" });
    track("on_trail", { trail: "krivan" });
    track("trip_search_town");
    expect(kept.map((b) => JSON.parse(b))).toEqual([
      { name: "trip_open", detail: "" },
      { name: "on_trail", detail: "" },
    ]);
  });

  it("sends list_empty once for the same filters in a row", async () => {
    const { sent } = await setup();
    const { trackListEmpty } = await import("./analytics");
    trackListEmpty({ kind: "hrad" });
    trackListEmpty({ kind: "hrad" });
    trackListEmpty({ kind: "vrchol" });
    expect(sent.filter(([n]) => n === "list_empty").map(([, d]) => d)).toEqual([{ kind: "hrad" }, { kind: "vrchol" }]);
  });
});
