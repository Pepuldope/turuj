import { describe, expect, it } from "vitest";
import { cleanup, cleanupStatements } from "@/lib/cleanup";

describe("hourly clean-up", () => {
  it("deletes expired codes and sessions and messages older than a year", () => {
    const now = Date.UTC(2026, 10, 3, 12);
    const s = cleanupStatements(now);
    expect(s[0]).toBe(`DELETE FROM login_code WHERE expires < ${now}`);
    expect(s[1]).toBe(`DELETE FROM account_session WHERE expires < ${now}`);
    expect(s[2]).toBe("DELETE FROM feedback WHERE at < '2025-11-03T12:00:00.000Z'");
    expect(s[3]).toBe("DELETE FROM review WHERE reviewer LIKE 'loadtest-%'");
    expect(s[4]).toBe("DELETE FROM day_budget WHERE day < '2026-11-03'");
    // Sync deletion marks after 90 days (review A50).
    expect(s[5]).toBe(`DELETE FROM account_item WHERE gone = 1 AND at < ${now - 90 * 86400_000}`);
  });

  it("carries on past a table that doesn't exist yet", async () => {
    const ran: string[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: () => { throw new Error("unused"); },
        first: async () => null,
        all: async () => ({ results: [] }),
        run: async () => {
          ran.push(sql);
          if (sql.includes("feedback")) throw new Error("no such table: feedback");
          return { meta: { changes: 2 } };
        },
      }),
      batch: async () => [],
    };
    expect(await cleanup(db as never)).toBe(10);
    expect(ran.filter((s) => s.startsWith("DELETE"))).toHaveLength(6);
  });
});
