// The cron's sending (lib/pushPlan.ts sendDue), against an in-memory SQLite in D1's shape (as lib/dayBudget.test.ts).
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import type { D1Like, D1Statement } from "./d1";

vi.mock("@/lib/webPush", () => ({
  newVapidKeys: async () => ({ privateJwk: {} }),
  sendPush: vi.fn(async () => "ok"),
}));
vi.mock("@/lib/met", () => ({ fetchForecast: vi.fn(async () => null) }));
vi.mock("@/lib/eve", async (orig) => ({ ...(await orig<typeof import("@/lib/eve")>()), eveMessage: () => ({ title: "t", body: "b", url: "/", tag: "x" }) }));

import { CALLS_PER_RUN, MAX_SENDS_PER_RUN, MAX_TRIPS_PER_PHONE, MAX_WATCH_PER_RUN, cancelEve, planEve, planReminders, planWatch, sendDue, vapidKeys } from "./pushPlan";
import { sendPush } from "@/lib/webPush";
import { fetchForecast } from "@/lib/met";
import type { EveJob } from "@/lib/eve";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

/** D1 in memory; counts its calls the way a Worker's subrequests count them (a batch is one). */
function d1() {
  const sqlite = new DatabaseSync(":memory:");
  const calls = { n: 0 };
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => (calls.n++, sqlite.prepare(sql).run(...values)),
    first: async <T,>() => (calls.n++, (sqlite.prepare(sql).get(...values) as T | undefined) ?? null),
    all: async <T,>() => (calls.n++, { results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  const db: D1Like = {
    prepare: (sql) => statement(sql),
    batch: async (s) => {
      calls.n++;
      calls.n -= s.length;
      for (const x of s) await x.run();
    },
  };
  return { db, calls, sqlite };
}

const NOW = 1_800_000_000_000;

async function add(db: D1Like, i: number, at: number, kind = "turn") {
  await sendDue(db, 0); // makes the tables
  const sub = JSON.stringify({ endpoint: `https://push.example/${i}`, keys: { p256dh: "a", auth: "b" } });
  const message = kind === "eve" ? JSON.stringify({ slug: "trip", lat: 49, lon: 20 }) : "{}";
  await db.prepare(`INSERT INTO push_plan (endpoint, slug, kind, at, sub, message) VALUES (?, ?, ?, ?, ?, ?)`).bind(`https://push.example/${i}`, "trip", kind, at, sub, message).run();
}

const left = (sqlite: DatabaseSync) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM push_plan`).get() as { n: number }).n;

describe("sendDue", () => {
  it("claims a run's worth and leaves the rest for the next run", async () => {
    vi.mocked(sendPush).mockClear();
    const { db, sqlite } = d1();
    for (let i = 0; i < 100; i++) await add(db, i, NOW - 1000);
    expect((await sendDue(db, NOW)).sent).toBe(MAX_SENDS_PER_RUN);
    expect(left(sqlite)).toBe(100 - MAX_SENDS_PER_RUN);
    expect((await sendDue(db, NOW + 300_000)).sent).toBe(MAX_SENDS_PER_RUN);
    expect((await sendDue(db, NOW + 600_000)).sent).toBe(100 - 2 * MAX_SENDS_PER_RUN);
    expect(left(sqlite)).toBe(0);
  });

  it("stays inside the subrequest budget, evening reminders counting twice (review A17)", async () => {
    const { db, calls, sqlite } = d1();
    for (let i = 0; i < 40; i++) await add(db, i, NOW - 1000, "eve");
    await vapidKeys(db); // made once, on the very first run
    vi.mocked(sendPush).mockClear();
    calls.n = 0;
    const r = await sendDue(db, NOW);
    expect(r.sent).toBe(Math.floor(CALLS_PER_RUN / 2));
    expect(calls.n + r.sent * 2).toBeLessThanOrEqual(50);
    expect(left(sqlite)).toBe(40 - Math.floor(CALLS_PER_RUN / 2));
  });

  it("a run stopped half way loses nothing: the next one sends what it had taken (review, Dec 2026)", async () => {
    const { db, sqlite } = d1();
    for (let i = 0; i < 5; i++) await add(db, i, NOW - 1000, "sunset");
    await vapidKeys(db);
    // The CPU limit stops the run in the middle of its sends.
    vi.mocked(sendPush).mockImplementationOnce(async () => "ok").mockImplementationOnce(async () => {
      throw new Error("Worker exceeded CPU time limit");
    });
    await expect(sendDue(db, NOW)).rejects.toThrow();
    vi.mocked(sendPush).mockReset();
    vi.mocked(sendPush).mockResolvedValue("ok");
    // Right after, the taken ones are not sent twice; two minutes on they come back.
    expect((await sendDue(db, NOW + 30_000)).sent).toBe(0);
    expect((await sendDue(db, NOW + 150_000)).sent).toBe(5);
    expect(left(sqlite)).toBe(0);
  });

  it("sends 'turn back' before the rest, however many others wait (review A18)", async () => {
    const { db } = d1();
    for (let i = 0; i < 60; i++) await add(db, i, NOW - 2000, "sunset");
    await add(db, 999, NOW - 1000, "turn");
    vi.mocked(sendPush).mockClear();
    await sendDue(db, NOW);
    expect(vi.mocked(sendPush).mock.calls[0][0].endpoint).toBe("https://push.example/999");
  });

  it("puts a failed send back while it is fresh", async () => {
    const { db, sqlite } = d1();
    await add(db, 1, NOW - 1000);
    vi.mocked(sendPush).mockResolvedValueOnce("failed");
    expect((await sendDue(db, NOW)).sent).toBe(0);
    expect(left(sqlite)).toBe(1);
    expect((await sendDue(db, NOW + 300_000)).sent).toBe(1);
  });

  it("drops stale walk reminders without using up the sends", async () => {
    const { db } = d1();
    for (let i = 0; i < 60; i++) await add(db, i, NOW - 40 * 60_000);
    await add(db, 99, NOW - 1000);
    expect(await sendDue(db, NOW)).toEqual({ sent: 1, dropped: 60 });
  });

  it("40 subscriptions the push service refuses for good don't hold back a real 'turn back' (review, Dec 2026)", async () => {
    const { db, sqlite } = d1();
    for (let i = 0; i < 40; i++) await add(db, i, NOW - 2000, "turn");
    await add(db, 999, NOW - 1000, "turn");
    vi.mocked(sendPush).mockClear();
    vi.mocked(sendPush).mockImplementation(async (sub) => (sub.endpoint.endsWith("/999") ? "ok" : "gone"));
    let sent = 0;
    for (let run = 0; run < 2; run++) sent += (await sendDue(db, NOW + run * 300_000)).sent;
    vi.mocked(sendPush).mockImplementation(async () => "ok");
    expect(sent).toBe(1);
    expect(left(sqlite)).toBe(0);
  });
});

describe("planReminders", () => {
  it("takes reminders for at most MAX_TRIPS_PER_PHONE trips per phone, and always re-plans one it has", async () => {
    const { db } = d1();
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/p", keys: { p256dh: "a", auth: "b" } };
    const item = [{ kind: "turn" as const, at: NOW + 3600_000 }];
    for (let i = 0; i < MAX_TRIPS_PER_PHONE; i++) expect(await planReminders(db, sub, `trip-${i}`, "x", item, "sk", NOW)).toBe(1);
    expect(await planReminders(db, sub, "one-more", "x", item, "sk", NOW)).toBe(0);
    expect(await planReminders(db, sub, "trip-0", "x", item, "sk", NOW)).toBe(1);
  });
});

describe("the forecast watch (C314)", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/w", keys: { p256dh: "a", auth: "b" } };
  // A walk two days after NOW, 6 hours long.
  const job = (slug = "sitno"): EveJob => ({ name: "Sitno", slug, lang: "sk", lat: 48.4, lon: 18.87, from: NOW + 48 * 3600_000, to: NOW + 54 * 3600_000, leave: null, closedUntil: [] });
  const rows = (sqlite: DatabaseSync) => sqlite.prepare(`SELECT kind, at, message FROM push_plan ORDER BY kind`).all() as { kind: string; at: number; message: string }[];
  const storm = () => {
    const j = job();
    return { updated: "", steps: [0, 1, 2, 3, 4, 5].map((h) => ({ t: new Date(j.from + h * 3600_000).toISOString(), hours: 1, temp: 10, wind: 3, rain: 2, symbol: h === 3 ? "rainandthunder" : "rain" })) };
  };

  it("comes with the evening reminder, and goes with it", async () => {
    const { db, sqlite } = d1();
    expect(await planEve(db, sub, job(), NOW + 30 * 3600_000, NOW)).toBe(true);
    expect(rows(sqlite).map((r) => r.kind)).toEqual(["eve", "wx"]);
    await cancelEve(db, sub.endpoint, "sitno");
    expect(rows(sqlite)).toEqual([]);
  });

  it("stays away when weather alerts are off on /nastavenia, and an earlier watch goes", async () => {
    const { db, sqlite } = d1();
    await planEve(db, sub, job(), NOW + 30 * 3600_000, NOW);
    expect(await planEve(db, sub, job(), NOW + 30 * 3600_000, NOW, false)).toBe(true);
    expect(rows(sqlite).map((r) => r.kind)).toEqual(["eve"]);
  });

  it("starts three days ahead, looks again later and writes when a storm turns up", async () => {
    const { db, sqlite } = d1();
    // Saved four days ahead: the trip page showed a forecast too far out to count, so the first check may write.
    const far = { ...job(), from: NOW + 73 * 3600_000, to: NOW + 79 * 3600_000 };
    await planWatch(db, sub, far, NOW);
    expect(rows(sqlite)[0].at).toBe(NOW + 3600_000);
    vi.mocked(sendPush).mockClear();
    vi.mocked(fetchForecast).mockResolvedValueOnce(null);
    expect((await sendDue(db, NOW + 3600_000)).sent).toBe(0);
    const [wx] = rows(sqlite);
    expect(wx.at).toBeGreaterThan(NOW + 3600_000);
    const s = storm();
    s.steps = s.steps.map((x) => ({ ...x, t: new Date(new Date(x.t).getTime() + 25 * 3600_000).toISOString() }));
    vi.mocked(fetchForecast).mockResolvedValueOnce(s);
    expect((await sendDue(db, wx.at)).sent).toBe(1);
    const text = JSON.parse(vi.mocked(sendPush).mock.calls[0][1] as string);
    expect(text.title).toContain("Predpoveď sa zhoršila");
    expect(text.urgent).toBeUndefined();
    expect(JSON.parse(rows(sqlite)[0].message).sent).toBe(1);
  });

  it("checks only a few watches a run, so the run stays inside its CPU time", async () => {
    const { db, sqlite } = d1();
    for (let i = 0; i < 20; i++) await planWatch(db, { ...sub, endpoint: `${sub.endpoint}${i}` }, job(`t-${i}`), NOW - 1000);
    vi.mocked(fetchForecast).mockClear();
    await sendDue(db, NOW);
    expect(vi.mocked(fetchForecast)).toHaveBeenCalledTimes(MAX_WATCH_PER_RUN);
    expect(rows(sqlite).filter((r) => r.at <= NOW)).toHaveLength(20 - MAX_WATCH_PER_RUN);
  });

  it("drops an iPhone app's watch while the server has no Apple key, without asking MET", async () => {
    const { db, sqlite } = d1();
    await planWatch(db, { apns: "ab".repeat(32), env: "production" }, job(), NOW - 1000);
    vi.mocked(fetchForecast).mockClear();
    expect((await sendDue(db, NOW)).dropped).toBe(1);
    expect(vi.mocked(fetchForecast)).not.toHaveBeenCalled();
    expect(rows(sqlite)).toEqual([]);
  });
});
