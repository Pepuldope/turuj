import type { D1Like, D1Statement } from "@/lib/d1";

// Previews (every PR build, *.workers.dev) share the live database (lib/previewGuard.ts). Writing
// routes already refuse there, but read paths make their tables on first use (CREATE TABLE IF NOT
// EXISTS, ALTER TABLE ... ADD COLUMN), so an unreviewed branch could change the live tables
// (outside review A26, 6 Dec 2026). On a preview the worker hands the app this wrapper instead:
// reads go through, and anything that would change the database does nothing and finds no rows.

/** Does this statement only read? Anything else (CREATE, ALTER, INSERT, PRAGMA...) counts as a change. */
export function onlyReads(sql: string): boolean {
  const s = sql.replace(/^(\s+|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, "");
  const first = /^[A-Za-z]+/.exec(s)?.[0]?.toUpperCase();
  if (first === "SELECT") return true;
  // A WITH can end in a write.
  if (first === "WITH") return !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(s);
  return false;
}

const SKIPPED = Symbol("skipped");

/** A statement that changes nothing: run() succeeds, nothing is found. */
function skipped(): D1Statement & { [SKIPPED]: true } {
  const st = {
    [SKIPPED]: true as const,
    bind: () => st,
    run: async () => ({ success: true, results: [], meta: { changes: 0, rows_written: 0 } }),
    first: async () => null,
    all: async () => ({ results: [] }),
  };
  return st;
}

const isSkipped = (s: D1Statement): boolean => (s as { [SKIPPED]?: true })[SKIPPED] === true;

/** The database with every change turned into a no-op. */
export function readOnlyDb(db: D1Like): D1Like {
  return {
    prepare: (sql) => (onlyReads(sql) ? db.prepare(sql) : skipped()),
    async batch(statements) {
      const real = statements.filter((s) => !isSkipped(s));
      const got = real.length ? ((await db.batch(real)) as unknown[]) : [];
      let i = 0;
      // Results in the order asked, an empty one where a change was skipped.
      return statements.map((s) => (isSkipped(s) ? { success: true, results: [], meta: { changes: 0, rows_written: 0 } } : got[i++]));
    },
  };
}
