import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EveJob } from "@/lib/eve";
import { cancelEveOnPhone, plantEveOnPhone, startReminder } from "@/lib/eveNative";

const at = Date.UTC(2027, 0, 9, 18);
const job: EveJob = { name: "Sitno", slug: "sitno", lang: "sk", lat: 48.4, lon: 18.87, from: at + 14 * 3600_000, to: at + 18 * 3600_000, leave: at + 15 * 3600_000, closedUntil: [] };
const hour = (h: number) => ({ t: new Date(job.from + h * 3600_000).toISOString(), hours: 1, temp: -2, wind: 2, precip: 0, symbol: "clearsky_day" });

function app() {
  const call = vi.fn(async (cmd: string, _args?: unknown) => (cmd === "reminders.set" ? { permission: "granted", planned: 1 } : true)); // eslint-disable-line @typescript-eslint/no-unused-vars
  vi.stubGlobal("window", { TurujApp: { platform: "ios", version: "1.0", api: 1, call } });
  return call;
}
const sets = (call: ReturnType<typeof app>) => call.mock.calls.filter(([cmd]) => cmd === "reminders.set");
const settle = () => new Promise((r) => setTimeout(r, 20));

// The reminder comes this evening: the forecast is fresh enough to go in.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at - 2 * 3600_000);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the evening reminder planned on the phone", () => {
  it("is planned before the forecast answers", async () => {
    const call = app();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    expect(await plantEveOnPhone("sitno", job, at, "/w")).toBe("planned");
    expect(sets(call)).toHaveLength(1);
    expect(sets(call)[0][1]).toMatchObject({ group: "eve:sitno", items: [{ kind: "eve", at }] });
  });

  it("is written again once the forecast is there", async () => {
    const call = app();
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ steps: [0, 1, 2, 3, 4].map(hour) }) }));
    await plantEveOnPhone("sitno", job, at, "/w");
    await settle();
    expect(sets(call)).toHaveLength(2);
  });

  it("leaves the weather out while the reminder is days away (review, Dec 2026)", async () => {
    vi.setSystemTime(at - 5 * 24 * 3600_000);
    const call = app();
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ steps: [0, 1, 2, 3, 4].map(hour) }) }));
    vi.stubGlobal("fetch", fetch);
    expect(await plantEveOnPhone("sitno", job, at, "/w")).toBe("planned");
    await settle();
    expect(sets(call)).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not come back when it is cancelled while the forecast loads", async () => {
    const call = app();
    let answer: (v: unknown) => void = () => {};
    vi.stubGlobal("fetch", () => new Promise((r) => (answer = r)));
    await plantEveOnPhone("sitno", job, at, "/w");
    await cancelEveOnPhone("sitno");
    answer({ ok: true, json: async () => ({ steps: [0, 1, 2, 3, 4].map(hour) }) });
    await settle();
    expect(sets(call)).toHaveLength(1);
    expect(call).toHaveBeenLastCalledWith("reminders.cancel", { group: "eve:sitno" });
  });

  it("hands the server the forecast watch when the app gets Apple push (C314)", async () => {
    const token = "ab".repeat(32);
    const call = vi.fn(async (cmd: string) => (cmd === "reminders.set" ? { permission: "granted", planned: 1 } : cmd === "push.token" ? { token, env: "production" } : true));
    vi.stubGlobal("window", { TurujApp: { platform: "ios", version: "1.2", api: 5, features: ["reminders", "weatherAlerts"], call } });
    const fetch = vi.fn(async (..._a: unknown[]) => ({ ok: true, json: async () => ({ planned: true }) })); // eslint-disable-line @typescript-eslint/no-unused-vars
    vi.stubGlobal("fetch", fetch);
    vi.setSystemTime(at - 5 * 24 * 3600_000);
    await plantEveOnPhone("sitno", job, at, "/w");
    await settle();
    const posted = fetch.mock.calls.filter(([url]) => url === "/api/push").map(([, init]) => JSON.parse((init as { body: string }).body));
    expect(posted).toEqual([expect.objectContaining({ action: "watch", slug: "sitno", sub: { apns: token, env: "production" }, job })]);
    await cancelEveOnPhone("sitno");
    await settle();
    expect(fetch.mock.calls.map(([, init]) => JSON.parse((init as { body: string }).body).action)).toContain("watch-cancel");
  });
});

describe("the start-time notification (Peter 28 Dec 2026: \"want to start the trip?\")", () => {
  it("comes at the plan's start and opens the trail screen that starts recording", () => {
    const r = startReminder("sitno~2027-01-10", job, at);
    expect(r).toMatchObject({ kind: "start", at: job.from, title: "Sitno: ste na štarte?" });
    expect(r?.url).toBe("/ulozene?na-trase=sitno~2027-01-10&zaznam=1");
  });
  it("is English on the English site", () => {
    const r = startReminder("sitno", { ...job, lang: "en" }, at);
    expect(r?.title).toBe("Sitno: at the start?");
    expect(r?.url.startsWith("/en/ulozene?")).toBe(true);
  });
  it("is not planned once the start has passed", () => {
    expect(startReminder("sitno", job, job.from)).toBeNull();
  });
  it("rides with the evening reminder only in an app that records walks", async () => {
    const call = vi.fn(async (cmd: string) => (cmd === "reminders.set" ? { permission: "granted", planned: 2 } : true));
    vi.stubGlobal("window", { TurujApp: { platform: "ios", version: "1.3", api: 5, features: ["reminders", "track"], call } });
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    await plantEveOnPhone("sitno", job, at, "/w");
    const items = (call.mock.calls.find(([c]) => c === "reminders.set") as unknown as [string, { items: { kind: string }[] }])[1].items;
    expect(items.map((i) => i.kind)).toEqual(["eve", "start"]);
  });
  it("stays out when turned off in Nastavenia", async () => {
    const call = vi.fn(async (cmd: string) => (cmd === "reminders.set" ? { permission: "granted", planned: 1 } : true));
    vi.stubGlobal("window", { TurujApp: { platform: "ios", version: "1.3", api: 5, features: ["reminders", "track"], call } });
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "turuj-start-off" ? "1" : null), setItem() {}, removeItem() {} });
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    await plantEveOnPhone("sitno", job, at, "/w");
    const items = (call.mock.calls.find(([c]) => c === "reminders.set") as unknown as [string, { items: { kind: string }[] }])[1].items;
    expect(items.map((i) => i.kind)).toEqual(["eve"]);
  });
});
