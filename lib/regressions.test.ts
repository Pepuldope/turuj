// Peter's past complaints that can be checked in the source text itself (23 Dec 2026). The browser checks
// are scripts/regression-check.mjs; the full list with his words and dates is docs/regressions.md.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EN } from "./en";

const ROOTS = ["app", "components", "lib"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|mdx?)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

/** The code without its comments: notes to programmers may quote the old wording. */
function withoutComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const SOURCES = ROOTS.flatMap(files).map((path) => ({ path, text: withoutComments(readFileSync(path, "utf8")) }));

/** Every place a pattern shows in site text, as "file: match". */
function hits(re: RegExp, only?: (path: string) => boolean): string[] {
  return SOURCES.filter((s) => !only || only(s.path)).flatMap((s) => [...s.text.matchAll(re)].map((m) => `${s.path}: ${m[0]}`));
}

describe("Peter's past complaints (source text)", () => {
  it('S01 "link", never "odkaz" (Peter, 29 Nov 2026)', () => {
    // lib/en.ts holds the Slovak lines as keys, so it is checked too.
    expect(hits(/\bodkaz\w*/gi)).toEqual([]);
  });

  it('S03 the site never promises a "bezpečný výlet" (positioning rule)', () => {
    expect(hits(/bezpečn\w+ (výlet|túr|tras)\w*/gi)).toEqual([]);
  });

  it('S04 the kids tag reads "aj pre deti", never just "pre deti" (Peter 16 Nov 2026, C174)', () => {
    expect(hits(/t\(\s*"pre deti"|tr\(\s*\w+,\s*"pre deti"|"pre deti":/g)).toEqual([]);
  });

  it("S05 never a made-up popstate: Next reloads the whole page on it (Naplánovať výlet reloaded, 23 Dec 2026)", () => {
    expect(hits(/new PopStateEvent/g)).toEqual([]);
  });

  it('S06 English: "Have you been here before?", not "Have you ever been here?" (Peter 22 Dec 2026, C295)', () => {
    expect(Object.values(EN).filter((v) => /ever been here/i.test(v))).toEqual([]);
  });

  it('S07 a toggle says what it does, not a state: no "Zapnuté"/"Vypnuté" labels (Peter 22 Oct 2026)', () => {
    expect(hits(/t\(\s*"(Zapnuté|Vypnuté)"\s*\)/g)).toEqual([]);
  });

  it('S08 every "Zobraziť ďalšie" list uses the shared ShowMore button, so its rows roll out (Peter 26 Dec 2026: custom routes popped)', () => {
    // components/ShowMore.tsx draws the button and lib/showMore.ts holds its words; a list of its own pops its rows in.
    expect(hits(/t\(\s*"Zobraziť (ďalš\w*|menej|len)[^"]*"/g, (p) => !/components[\\/]ShowMore\.tsx$/.test(p))).toEqual([]);
  });

  it("S09 every native fold (<details>) rolls open with .details-roll (Peter 26 Dec 2026: the FAQ answers popped)", () => {
    expect(hits(/<details(?![^>]*details-roll)[^>]*>/g)).toEqual([]);
  });

  it("S10 home cards name no day the visitor didn't pick, and a closed trip says until when (Peter 31 Dec 2026: \"closed tomorrow\")", () => {
    // Home has no day picker: a closed card says "Momentálne uzavretý · otvára sa 16. 6." (lib/closures.ts closedLine).
    const home = (p: string) => /components[\\/](TripCard|HomeExplorer)\.tsx$/.test(p);
    expect(hits(/t\(\s*"\{Day\}[^"]*"/g, home)).toEqual([]);
    expect(hits(/t\(\s*"[^"]*je chodník uzavretý[^"]*"/g, home)).toEqual([]);
    // The pop-up over the map says it too (Peter 31 Dec: "the most critical place").
    expect(hits(/item\.closed && \(/g, (p) => /HomeExplorer\.tsx$/.test(p)).length).toBeGreaterThan(0);
  });
});
