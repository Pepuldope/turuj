import { describe, expect, it } from "vitest";
import { redirectTarget } from "./slugRedirects";

const table = { "volovec-woowiec": "volovec-zapadne-tatry", "a": "b", "b": "c", "loop1": "loop2", "loop2": "loop1" };

describe("redirectTarget", () => {
  it("finds the new slug of a renamed trip", () => {
    expect(redirectTarget("volovec-woowiec", table)).toBe("volovec-zapadne-tatry");
  });
  it("follows chains to the last slug", () => {
    expect(redirectTarget("a", table)).toBe("c");
  });
  it("knows nothing about a slug that was never renamed", () => {
    expect(redirectTarget("rysy", table)).toBeNull();
  });
  it("survives a loop in the table", () => {
    expect(redirectTarget("loop1", table)).not.toBe("loop1");
  });
});

describe("the shipped redirect table", () => {
  it("only leads to trips that exist, never from one", async () => {
    const { readFileSync } = await import("node:fs");
    const table = JSON.parse(readFileSync("data/slug-redirects.json", "utf8")).redirects as Record<string, string>;
    const live = new Set<string>();
    for (const f of ["public/data/trips/index.json", "data/trip-variants.json"])
      for (const t of JSON.parse(readFileSync(f, "utf8")).trips as { slug: string }[]) live.add(t.slug);
    for (const from of Object.keys(table)) {
      expect(live.has(from), from).toBe(false);
      expect(live.has(redirectTarget(from, table) ?? ""), from).toBe(true);
    }
  });
});

describe("isNearGuess (review A9)", () => {
  it("only the listed guesses are temporary", async () => {
    const { isNearGuess } = await import("./slugRedirects");
    expect(isNearGuess("gone-peak", new Set(["gone-peak"]))).toBe(true);
    expect(isNearGuess("volovec-woowiec", new Set(["gone-peak"]))).toBe(false);
  });
});
