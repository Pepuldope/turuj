import { afterEach, describe, expect, it, vi } from "vitest";
import { asRecording, asTracks, cancelNativeReminders, eveGroup, nativeApp, nativeNotifications, setNativeReminders, stopRecordingOf, trackMinutes, walkGroup } from "@/lib/nativeApp";

// The page's side of the iPhone app (ios/Turuj/Bridge.swift). The app is stood in for by a fake `window.TurujApp`.

function withApp(call: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  vi.stubGlobal("window", { TurujApp: { platform: "ios", version: "1.0", api: 1, call } });
}

afterEach(() => vi.unstubAllGlobals());

describe("nativeApp", () => {
  it("is null in a browser and on the server", () => {
    expect(nativeApp()).toBeNull();
    vi.stubGlobal("window", {});
    expect(nativeApp()).toBeNull();
    vi.stubGlobal("window", { TurujApp: { platform: "ios" } });
    expect(nativeApp()).toBeNull();
  });

  it("is the app's object inside the app", () => {
    withApp(async () => null);
    expect(nativeApp()?.platform).toBe("ios");
  });
});

describe("reminders planned on the phone", () => {
  const item = { kind: "turn", at: 1_800_000_000_000, title: "Čas na návrat · Kriváň", body: "…", url: "/ulozene?na-trase=krivan" };

  it("sends the group and its items, and says they are planned", async () => {
    const call = vi.fn(async () => ({ permission: "granted", planned: 1 }));
    withApp(call);
    expect(await setNativeReminders(walkGroup("krivan"), [item])).toBe("planned");
    expect(call).toHaveBeenCalledWith("reminders.set", { group: "walk:krivan", items: [item] });
  });

  it("says denied when notifications are off for the app", async () => {
    withApp(async () => ({ permission: "denied", planned: 0 }));
    expect(await setNativeReminders(walkGroup("krivan"), [item])).toBe("denied");
  });

  it("says failed when the app does not answer, or there is no app", async () => {
    expect(await setNativeReminders(walkGroup("krivan"), [item])).toBe("failed");
    withApp(async () => {
      throw new Error("gone");
    });
    expect(await setNativeReminders(walkGroup("krivan"), [item])).toBe("failed");
  });

  it("drops one kind or the whole group, and never throws", async () => {
    const call = vi.fn(async () => true);
    withApp(call);
    await cancelNativeReminders(walkGroup("krivan"), "turn");
    await cancelNativeReminders(eveGroup("krivan~2"));
    expect(call).toHaveBeenNthCalledWith(1, "reminders.cancel", { group: "walk:krivan", kind: "turn" });
    expect(call).toHaveBeenNthCalledWith(2, "reminders.cancel", { group: "eve:krivan~2" });
    withApp(async () => {
      throw new Error("gone");
    });
    await expect(cancelNativeReminders(walkGroup("krivan"))).resolves.toBeUndefined();
  });

  it("reads whether notifications were allowed", async () => {
    withApp(async () => ({ notifications: "granted" }));
    expect(await nativeNotifications()).toBe("granted");
    withApp(async () => ({ notifications: "denied" }));
    expect(await nativeNotifications()).toBe("denied");
    withApp(async () => ({}));
    expect(await nativeNotifications()).toBe("default");
  });
});

describe("the recorded walk", () => {
  const running = { recording: true, id: "t20261206-080000", slug: "krivan", name: "Kriváň", startedAt: 1_000_000, points: 43, distanceM: 252, ascentM: 0 };

  it("reads the app's status, whatever shape comes back", () => {
    expect(asRecording(running)).toEqual(running);
    expect(asRecording({ recording: false })).toEqual({ recording: false });
    expect(asRecording(null)).toEqual({ recording: false });
    // "recording" without a walk is not a recording.
    expect(asRecording({ recording: true })).toEqual({ recording: false });
  });

  it("reads the list and skips what is not a walk", () => {
    const done = { id: "t1", slug: "krivan", name: "Kriváň", startedAt: 1_000_000, endedAt: 4_600_000, points: 900, distanceM: 9200, ascentM: 1126 };
    expect(asTracks([done, { nope: true }, null])).toEqual([done]);
    expect(asTracks("not a list")).toEqual([]);
  });

  it("counts minutes to the end, or to now while it runs", () => {
    expect(trackMinutes({ id: "t1", slug: "", name: "", startedAt: 0, endedAt: 3_600_000, points: 2, distanceM: 0, ascentM: 0 }, 9_999_999)).toBe(60);
    expect(trackMinutes({ id: "t1", slug: "", name: "", startedAt: 0, points: 2, distanceM: 0, ascentM: 0 }, 1_800_000)).toBe(30);
  });

  it("ends the recording only when it is this trip's", async () => {
    const call = vi.fn(async (cmd: string) => (cmd === "track.status" ? running : { kept: true }));
    withApp(call);
    await stopRecordingOf("chopok");
    expect(call).toHaveBeenCalledTimes(1);
    await stopRecordingOf("krivan");
    expect(call).toHaveBeenLastCalledWith("track.stop");
  });
});
