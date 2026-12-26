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

import { CALLS_PER_RUN, MAX_SENDS_PER_RUN, MAX_TRIPS_PER_PHONE, planReminders, sendDue, vapidKeys } from "./pushPlan";
import { sendPush } from "@/lib/webPush";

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
