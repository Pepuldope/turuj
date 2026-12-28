import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The installed iPhone app answers the site's calls in ios/Turuj/Bridge.swift. A site deploy reaches every phone at
// once, but a new app version only after App Review, so a call the site makes that the installed app doesn't know
// would break silently. This test finds every app.call("…") in the site's code and checks Bridge.swift answers it.

const root = join(__dirname, "..");
const bridge = readFileSync(join(root, "ios/Turuj/Bridge.swift"), "utf8");
const answered = new Set([...bridge.matchAll(/case\s+"([a-zA-Z.]+)"/g)].map((m) => m[1]));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const called = new Map<string, string>();
for (const file of ["lib", "components", "app"].flatMap((d) => files(join(root, d)))) {
  for (const m of readFileSync(file, "utf8").matchAll(/\.call\(\s*"([a-zA-Z]+\.[a-zA-Z.]+|info)"/g)) {
    if (!called.has(m[1])) called.set(m[1], file.slice(root.length + 1));
  }
}

describe("iPhone app bridge", () => {
  it("finds the site's calls (the search itself works)", () => {
    for (const cmd of ["info", "reminders.set", "reminders.cancel", "settings.open", "track.start", "widget.set", "live.turned"]) {
      expect(called.has(cmd), cmd).toBe(true);
    }
  });

  it("every call the site makes is answered by Bridge.swift", () => {
    const missing = [...called].filter(([cmd]) => !answered.has(cmd)).map(([cmd, file]) => `${cmd} (${file})`);
    expect(missing).toEqual([]);
  });
});
