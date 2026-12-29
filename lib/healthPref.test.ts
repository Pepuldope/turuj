import { describe, expect, it } from "vitest";
import { autoSaves, healthAskDue, HEALTH_LOOKBACK_MS } from "./healthPref";

describe("saving walks to Apple Health by themselves", () => {
  it("is off without a switch time", () => {
    expect(autoSaves(null, Date.now())).toBe(false);
  });
  it("saves walks that ended after the switch time, not before", () => {
    const since = 1_000_000;
    expect(autoSaves(since, since + 1)).toBe(true);
    expect(autoSaves(since, since)).toBe(true);
    expect(autoSaves(since, since - 1)).toBe(false);
  });
  it("never saves a walk still being recorded", () => {
    expect(autoSaves(1, undefined)).toBe(false);
  });
  it("looks back one day, so the walk just done counts", () => {
    expect(HEALTH_LOOKBACK_MS).toBe(24 * 3600_000);
  });
});

describe("asking once after the first walk", () => {
  it("asks when the app can save and the switch is off", () => {
    expect(healthAskDue(true, null, false)).toBe(true);
  });
  it("never asks twice, never when already on, never in an app that can't save", () => {
    expect(healthAskDue(true, null, true)).toBe(false);
    expect(healthAskDue(true, 1, false)).toBe(false);
    expect(healthAskDue(false, null, false)).toBe(false);
  });
});
