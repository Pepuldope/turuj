// "Pokračovať cez Google" inside the iPhone app (app/api/auth/google ?app=1): the flow ends in a one-time ticket in a
// turuj://signin link, not a session cookie, and a normal browser sign-in is unchanged.
import { createRequire } from "node:module";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

let db: D1Like | null = null;
vi.mock("@/lib/d1", () => ({ getDb: async () => db }));
const auth = await import("@/lib/auth");
const route = await import("@/app/api/auth/google/route");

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

process.env.GOOGLE_CLIENT_ID = "123-abc.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "s3cret";
const realFetch = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});

const idToken = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.y`;
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ id_token: idToken({ iss: "https://accounts.google.com", aud: "123-abc.apps.googleusercontent.com", sub: "g-1", email: "app@example.sk", email_verified: true, name: "App" }) }))) as unknown as typeof fetch;

const cookiesOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));

async function run(start: string) {
  const first = await route.GET(new Request(`https://turuj.sk/api/auth/google${start}`));
  const go = new URL(first.headers.get("Location")!);
  const cookie = cookiesOf(first).join("; ");
  const back = await route.GET(new Request(`https://turuj.sk/api/auth/google?code=c1&state=${go.searchParams.get("state")}`, { headers: { cookie } }));
  return { first, back };
}

describe("Google sign-in in the app", () => {
  const verifier = "app-verifier-0123456789-abcdefghijklmnopqrstu";

  it("ends in a ticket for the app, which only the verifier turns into a session", async () => {
    const challenge = await auth.challengeOf(verifier);
    const { first, back } = await run(`?app=1&challenge=${challenge}`);
    expect(first.headers.get("Location")).toMatch(/^https:\/\/accounts\.google\.com\//);
    const at = back.headers.get("Location")!;
    expect(at).toMatch(/^turuj:\/\/signin\?ticket=[A-Za-z0-9_-]{40,}$/);
    // No session cookie in the sheet.
    expect(cookiesOf(back).some((c) => c.startsWith(`${auth.SESSION_COOKIE}=`))).toBe(false);
    const got = await auth.redeemAppTicket(new URL(at).searchParams.get("ticket")!, verifier);
    expect(got?.account.email).toBe("app@example.sk");
  });

  it("a browser sign-in still sets the session and goes back to the page", async () => {
    const { back } = await run(`?next=${encodeURIComponent("/trasa/krivan")}`);
    expect(back.headers.get("Location")).toBe("/trasa/krivan");
    expect(cookiesOf(back).some((c) => c.startsWith(`${auth.SESSION_COOKIE}=`))).toBe(true);
  });

  it("a bad challenge closes the sheet with an error", async () => {
    const r = await route.GET(new Request("https://turuj.sk/api/auth/google?app=1&challenge=short"));
    expect(r.headers.get("Location")).toBe("turuj://signin?error=chyba-app");
  });
});
