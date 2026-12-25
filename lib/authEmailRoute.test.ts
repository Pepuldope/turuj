// POST /api/auth/email: the order of the day's mail cap and the new code (outside review, Dec 2026).
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

let db: D1Like | null = null;
let mailWorks = true;
const sent: string[] = [];
vi.mock("@/lib/d1", () => ({ getDb: async () => db }));
vi.mock("@/lib/authMail", () => ({
  sendCodeMail: async (_to: string, code: string) => {
    if (!mailWorks) return false;
    sent.push(code);
    return true;
  },
}));
const auth = await import("@/lib/auth");
const route = await import("@/app/api/auth/email/route");
const { MAIL_TO } = await import("@/lib/dayBudget");

function d1(sqlite: DatabaseSync): D1Like {
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async <T,>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return { prepare: (sql) => statement(sql), batch: async (s) => { for (const x of s) await x.run(); } };
}
const sqlite = new DatabaseSync(":memory:");
db = d1(sqlite);

const ask = (email: string) =>
  route.POST(new Request("https://turuj.sk/api/auth/email", { method: "POST", body: JSON.stringify({ email }), headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" } }));
const codeRow = (email: string) => sqlite.prepare(`SELECT code, sent FROM login_code WHERE email = ?`).get(email) as { code: string; sent: number } | undefined;

describe("POST /api/auth/email", () => {
  it("a request over the day's cap leaves the code in the inbox working", async () => {
    vi.useFakeTimers();
    const t0 = Date.UTC(2026, 11, 24, 8);
    for (let i = 0; i < MAIL_TO; i++) {
      vi.setSystemTime(t0 + i * 120_000);
      expect((await ask("cap@b.sk")).status).toBe(200);
    }
    const last = sent[sent.length - 1];
    const before = codeRow("cap@b.sk");
    vi.setSystemTime(t0 + MAIL_TO * 120_000);
    const over = await ask("cap@b.sk");
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "today" });
    expect(codeRow("cap@b.sk")).toEqual(before);
    expect(await auth.checkLoginCode("cap@b.sk", last)).toBe("ok");
    vi.useRealTimers();
  });

  it("drops a code whose mail could not be sent", async () => {
    mailWorks = false;
    const res = await ask("fail@b.sk");
    mailWorks = true;
    expect(res.status).toBe(503);
    expect(codeRow("fail@b.sk")).toBeUndefined();
  });
});
