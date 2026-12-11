import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";
import { onlyReads, readOnlyDb } from "@/lib/readOnlyDb";
import { spendBudget } from "@/lib/dayBudget";

interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

function d1() {
  const sqlite = new DatabaseSync(":memory:");
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async <T,>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  const db: D1Like = {
    prepare: (sql) => statement(sql),
    batch: async (s) => Promise.all(s.map((x) => x.all())),
  };
  return { db, sqlite };
}

const tables = (sqlite: DatabaseSync) => (sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[]).map((r) => r.name);

describe("read-only database on previews (review A26)", () => {
  it("tells reads from changes", () => {
    expect(onlyReads("SELECT 1")).toBe(true);
    expect(onlyReads("  -- note\n select * from x")).toBe(true);
    expect(onlyReads("WITH a AS (SELECT 1) SELECT * FROM a")).toBe(true);
    expect(onlyReads("WITH a AS (SELECT 1) DELETE FROM x")).toBe(false);
    for (const sql of ["CREATE TABLE IF NOT EXISTS x (a)", "ALTER TABLE x ADD COLUMN b", "INSERT INTO x VALUES (1)", "UPDATE x SET a = 1", "DELETE FROM x", "DROP TABLE x", "PRAGMA foreign_keys = ON", "/* c */ REPLACE INTO x VALUES (1)"]) {
      expect(onlyReads(sql)).toBe(false);
    }
  });

  it("reads go through, tables and rows are never changed", async () => {
    const { db, sqlite } = d1();
    sqlite.exec(`CREATE TABLE x (a INTEGER)`);
    sqlite.exec(`INSERT INTO x VALUES (1), (2)`);
    const ro = readOnlyDb(db);
    expect((await ro.prepare(`SELECT a FROM x ORDER BY a`).all<{ a: number }>()).results).toEqual([{ a: 1 }, { a: 2 }]);
    await ro.prepare(`INSERT INTO x VALUES (?)`).bind(3).run();
    await ro.prepare(`ALTER TABLE x ADD COLUMN b TEXT`).run();
    await ro.prepare(`CREATE TABLE y (a)`).run();
    const got = (await ro.batch([ro.prepare(`DELETE FROM x`), ro.prepare(`SELECT COUNT(*) AS n FROM x`)])) as unknown[];
    expect(got).toHaveLength(2);
    expect(got[1]).toEqual({ results: [{ n: 2 }] });
    expect(tables(sqlite)).toEqual(["x"]);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM x`).get()).toEqual({ n: 2 });
  });

  it("a write that reads back finds nothing", async () => {
    const { db, sqlite } = d1();
    expect(await spendBudget(readOnlyDb(db), "ors:test", 1)).toBe(1);
    expect(tables(sqlite)).toEqual([]);
  });
});
