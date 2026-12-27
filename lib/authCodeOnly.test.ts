// Signing in with only an email code was taken out (Peter 27 Dec 2026: "low security"). The code still proves the
// email on sign-up and before a new password, so /api/auth/code needs a password with it and a code alone starts
// no session (and isn't used up).
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

let db: D1Like | null = null;
vi.mock("@/lib/d1", () => ({ getDb: async () => db }));
const auth = await import("@/lib/auth");
const route = await import("@/app/api/auth/code/route");

function d1(sqlite: DatabaseSync): D1Like {
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async <T,>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return { prepare: (sql) => statement(sql), batch: async (s) => { for (const x of s) await x.run(); } };
}
db = d1(new DatabaseSync(":memory:"));

const post = (body: object) =>
  route.POST(new Request("https://turuj.sk/api/auth/code", { method: "POST", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) }));

describe("email code", () => {
  it("no longer signs in on its own", async () => {
    await auth.newLoginCode("kod@example.sk", "123456");
    const alone = await post({ email: "kod@example.sk", code: "123456" });
    expect(alone.status).toBe(400);
    expect(await alone.json()).toEqual({ error: "pw" });
    expect(alone.headers.get("Set-Cookie")).toBeNull();
  });

  it("still confirms the email when a password comes with it", async () => {
    const withPw = await post({ email: "kod@example.sk", code: "123456", password: "dlhe-heslo-1" });
    expect(withPw.status).toBe(200);
    expect(withPw.headers.get("Set-Cookie")).toContain(`${auth.SESSION_COOKIE}=`);
  });
});
