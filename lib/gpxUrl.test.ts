import { describe, expect, it } from "vitest";
import { gpxUrlFor } from "./gpx";

describe("gpxUrlFor", () => {
  it("puts the version before the route's name, so the route's track is still found", () => {
    const url = gpxUrlFor("gpx/skalka.gpx#skalka-krahule", ["a", 1])!;
    expect(url).toMatch(/^\/gpx\/skalka\.gpx\?v=[a-z0-9]+#skalka-krahule$/);
    expect(new URL(url, "http://x").hash).toBe("#skalka-krahule");
  });
  it("keeps a plain file plain", () => {
    expect(gpxUrlFor("gpx/skalka.gpx")).toBe("/gpx/skalka.gpx");
    expect(gpxUrlFor(null)).toBeNull();
  });
});
