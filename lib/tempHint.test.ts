import { describe, expect, it } from "vitest";
import { tempHint, tempTint } from "@/lib/kedyTimeline";
import type { RowCell } from "@/lib/kedyTimeline";

const row = (temps: (number | null)[], darkBefore = 7, darkAfter = 17): RowCell[] =>
  temps.map((temp, h) => ({ h, t: h, kind: null, temp, dark: h < darkBefore || h >= darkAfter, state: "plain" }));

describe("tempHint", () => {
  it("names the warmest daylight hour on a cold day", () => {
    const temps = Array.from({ length: 24 }, (_, h) => (h === 13 ? 3 : h === 2 ? 5 : -2));
    expect(tempHint(row(temps))).toEqual({ kind: "cold", at: 13, temp: 3 });
  });
  it("gives the hot stretch on a hot day", () => {
    const temps = Array.from({ length: 24 }, (_, h) => (h >= 12 && h <= 15 ? 31 : 22));
    expect(tempHint(row(temps, 5, 21))).toEqual({ kind: "hot", from: 12, to: 16, temp: 31 });
  });
  it("says nothing on a mild day or without a forecast", () => {
    expect(tempHint(row(Array.from({ length: 24 }, () => 15)))).toBeNull();
    expect(tempHint(row(Array.from({ length: 24 }, () => null)))).toBeNull();
  });
});

describe("tempTint", () => {
  it("tints only cold and hot hours", () => {
    expect(tempTint(15)).toBeUndefined();
    expect(tempTint(null)).toBeUndefined();
    expect(tempTint(-5)).toContain("--temp-cold");
    expect(tempTint(30)).toContain("--temp-hot");
  });
});
