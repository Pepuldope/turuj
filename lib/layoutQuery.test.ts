import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NARROW_QUERY, WIDE_QUERY } from "./layoutQuery";

// Peter 27 Dec 2026: an upright iPad is a big phone, a sideways one a computer. One rule for CSS and code.
const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|css)$/.test(f) && !f.endsWith(".test.ts") ? [p] : [];
  });
}

describe("phone or computer layout", () => {
  it("Tailwind's lg: and max-lg: use the same queries as the code", () => {
    expect(css).toContain(`@custom-variant lg {\n  @media ${WIDE_QUERY} { @slot; }`);
    expect(css).toContain(`@custom-variant max-lg {\n  @media ${NARROW_QUERY} { @slot; }`);
  });

  it("no page asks for the computer layout by width alone", () => {
    const root = join(__dirname, "..");
    const bad = ["app", "components", "lib"].flatMap((d) => files(join(root, d))).filter((p) => {
      const s = readFileSync(p, "utf8").replace(WIDE_QUERY, "").replace(NARROW_QUERY, "");
      return /(@media|matchMedia\()\s*\(?["'`]?\((min-width: (1024px|64rem)|max-width: 1023\.98px)\)["'`]?\s*[{)]/.test(s);
    });
    expect(bad).toEqual([]);
  });
});
