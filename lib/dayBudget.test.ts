// Daily budgets (outside review A1, A3), against an in-memory SQLite in D1's shape (as lib/syncStore.test.ts).
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";
import { MAIL_ALL, MAIL_FROM, MAIL_TO, budgetLeft, spendBudget, spendMail } from "@/lib/dayBudget";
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
