// Daily budgets (outside review A1, A3), against an in-memory SQLite in D1's shape (as lib/syncStore.test.ts).
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";
import { MAIL_ALL, MAIL_FROM, MAIL_TO, budgetLeft, returnBudget, spendBudget, spendMail, takeBudget, takeOne } from "@/lib/dayBudget";
import { clientKey } from "@/lib/routeGuard";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

function d1(): D1Like {
  const sqlite = new DatabaseSync(":memory:");
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async <T,>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return { prepare: (sql) => statement(sql), batch: async (s) => { for (const x of s) await x.run(); } };
}

/** As d1(), on a given database, calling `wrote` for every statement that changed a row. */
function d1Over(sqlite: DatabaseSync, wrote: () => void): D1Like {
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => {
      const r = sqlite.prepare(sql).run(...values) as { changes?: number };
      if (r.changes) wrote();
      return r;
    },
    first: async <T,>() => {
      const row = (sqlite.prepare(sql).get(...values) as T | undefined) ?? null;
      if (row && /^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) wrote();
      return row;
    },
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return { prepare: (sql) => statement(sql), batch: async (s) => { for (const x of s) await x.run(); } };
}

const NOW = Date.UTC(2026, 11, 10, 12);
const DAY = 86_400_000;

describe("day budget", () => {
  it("counts per scope and per UTC day", async () => {
    const d = d1();
    expect(await budgetLeft(d, "sync:a", 10, NOW)).toBe(10);
    expect(await spendBudget(d, "sync:a", 4, NOW)).toBe(4);
    expect(await spendBudget(d, "sync:a", 3, NOW)).toBe(7);
    expect(await budgetLeft(d, "sync:a", 10, NOW)).toBe(3);
    expect(await budgetLeft(d, "sync:b", 10, NOW)).toBe(10);
    expect(await budgetLeft(d, "sync:a", 10, NOW + DAY)).toBe(10);
  });

  it("caps code emails per address, per sender and for the whole site", async () => {
    const d = d1();
    for (let i = 0; i < MAIL_TO; i++) expect(await spendMail(d, "a@b.sk", "1.2.3.4", NOW)).toBe(true);
    expect(await spendMail(d, "a@b.sk", "1.2.3.4", NOW)).toBe(false);
    // One sender, many addresses.
    let sent = MAIL_TO;
    for (let i = 0; sent < MAIL_FROM; i++, sent++) expect(await spendMail(d, `x${i}@b.sk`, "1.2.3.4", NOW)).toBe(true);
    expect(await spendMail(d, "new@b.sk", "1.2.3.4", NOW)).toBe(false);
    // Many senders: the site stops at MAIL_ALL.
    let all = MAIL_FROM;
    for (let i = 0; all < MAIL_ALL; i++, all++) expect(await spendMail(d, `y${i}@b.sk`, `10.0.0.${i}`, NOW)).toBe(true);
    expect(await spendMail(d, "z@b.sk", "10.9.9.9", NOW)).toBe(false);
    // A new day starts over.
    expect(await spendMail(d, "z@b.sk", "10.9.9.9", NOW + DAY)).toBe(true);
  });

  it("takes only what is left, and writes nothing once the cap is reached", async () => {
    const sqlite = new DatabaseSync(":memory:");
    let writes = 0;
    const base = d1Over(sqlite, () => writes++);
    expect(await takeBudget(base, "sync:a", 6, 10, NOW)).toBe(6);
    expect(await takeBudget(base, "sync:a", 6, 10, NOW)).toBe(4);
    expect(await budgetLeft(base, "sync:a", 10, NOW)).toBe(0);
    writes = 0;
    for (let i = 0; i < 50; i++) expect(await takeOne(base, "met:1.2.3.4", 0, NOW)).toBe(false);
    for (let i = 0; i < 50; i++) expect(await takeBudget(base, "sync:a", 3, 10, NOW)).toBe(0);
    expect(writes).toBe(0);
    await returnBudget(base, "sync:a", 3, NOW);
    expect(await takeBudget(base, "sync:a", 5, 10, NOW)).toBe(3);
    // A first call asking more than the cap gets the cap.
    expect(await takeBudget(base, "sync:b", 50, 10, NOW)).toBe(10);
    expect(await budgetLeft(base, "sync:b", 10, NOW)).toBe(0);
  });

  it("parallel takes never add up past the cap", async () => {
    const d = d1();
    const got = await Promise.all(Array.from({ length: 10 }, () => takeBudget(d, "sync:p", 300, 2000, NOW)));
    expect(got.reduce((a, b) => a + b, 0)).toBe(2000);
  });

  it("a per-visitor cap stops counting once reached", async () => {
    const d = d1();
    for (let i = 0; i < 3; i++) expect(await takeOne(d, "met:x", 3, NOW)).toBe(true);
    for (let i = 0; i < 20; i++) expect(await takeOne(d, "met:x", 3, NOW)).toBe(false);
    expect(await budgetLeft(d, "met:x", 100, NOW)).toBe(97);
  });

  it("lets everything through without a database", async () => {
    expect(await spendMail(null, "a@b.sk", "1.2.3.4", NOW)).toBe(true);
  });
});

describe("client key", () => {
  it("keeps IPv4 and cuts IPv6 to its /64", () => {
    expect(clientKey("1.2.3.4")).toBe("1.2.3.4");
    expect(clientKey(null)).toBe("unknown");
    expect(clientKey("2a02:ab88:0001:0200:1111:2222:3333:4444")).toBe("2a02:ab88:1:200::/64");
    expect(clientKey("2a02:ab88:1:200::9")).toBe("2a02:ab88:1:200::/64");
    expect(clientKey("2A02:AB88:1:200:ffff::1")).toBe("2a02:ab88:1:200::/64");
    expect(clientKey("2a02::1")).toBe("2a02:0:0:0::/64");
  });
});

describe("counters that name a person (review, Dec 2026)", () => {
  it("keep a hash with the day's key, never the email or IP address", async () => {
    const raw = new DatabaseSync(":memory:");
    const d = d1Over(raw, () => {});
    expect(await spendMail(d, "peter@example.com", "1.2.3.4", NOW)).toBe(true);
    const scopes = (raw.prepare("SELECT scope FROM day_budget").all() as { scope: string }[]).map((r) => r.scope).join(" ");
    expect(scopes).not.toContain("peter@example.com");
    expect(scopes).not.toContain("1.2.3.4");
    // The same person on the same day still meets the cap.
    for (let i = 1; i < MAIL_TO; i++) expect(await spendMail(d, "Peter@example.com", `10.0.0.${i}`, NOW)).toBe(true);
    expect(await spendMail(d, "peter@example.com", "10.0.1.1", NOW)).toBe(false);
  });
});
