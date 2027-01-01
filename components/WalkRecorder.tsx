"use client";

import { MoreButton, PILL_SOFT } from "@/components/ActionMenu";
import { UiIcon } from "@/components/UiIcon";

import { useCallback, useEffect, useState } from "react";
import { formatDateSk, formatDistance, formatDurationShort } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { isoDayOf } from "@/lib/eve";
import { asRecording, asTracks, canLiveActivity, canRecord, canSaveToHealth, onNativeEvent, savedInHealth, saveToHealth, trackMinutes, useNativeApp } from "@/lib/nativeApp";
import type { LivePlan } from "@/lib/wayAhead";
import type { HealthSave, NativeApp, NativeTrack, RecordingStatus } from "@/lib/nativeApp";
import { track } from "@/lib/analytics";
import { useVisits } from "@/lib/visits";
import { walksWithoutVisit } from "@/lib/tripDone";
import { autoSaveToHealth, autoSaves, healthAutoSince, syncHealthAuto } from "@/lib/healthPref";

// Only inside the iPhone app (lib/nativeApp.ts): the app records the walk with the phone locked,
// which a web page can't. These are the page's controls for it; in a browser they render nothing.

/** The walk the app is recording now, kept up to date as points come in and when the app is on screen again. */
function useRecording(app: NativeApp | null): [RecordingStatus, (s: RecordingStatus) => void] {
  const [status, setStatus] = useState<RecordingStatus>({ recording: false });
  useEffect(() => {
    if (!app) return;
    let gone = false;
    const read = () =>
      app.call("track.status").then(
        (s) => !gone && setStatus(asRecording(s)),
        () => {}
      );
    read();
    const offTrack = onNativeEvent("track", (d) => setStatus(asRecording(d)));
    const offFront = onNativeEvent("front", read);
    return () => {
      gone = true;
      offTrack();
      offFront();
    };
  }, [app]);
  return [status, setStatus];
}

/** "2,4 km · 35 min" */
function summary(t: NativeTrack, now: number, lang: "sk" | "en"): string {
  return `${formatDistance(t.distanceM, lang)} · ${formatDurationShort(trackMinutes(t, now))}`;
}

type Note = "denied" | "kept" | "short" | "health" | null;

/** The notification at a saved trip's planned start time opens the trail screen with this: tap = start recording. */
export const START_PARAM = "zaznam";

/** In the trail screen: start and end the recording of this walk. */
export function WalkRecorder({ slug, name, plan }: { slug: string; name: string; plan?: () => LivePlan | null }) {
  const t = useT();
  const lang = useLang();
  const app = useNativeApp();
  const [status, setStatus] = useRecording(app);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [now, setNow] = useState(() => Date.now());

  // The app keeps its own copy of the Health switch (build 12 on), so it can save the walk even with the page gone.
  useEffect(() => {
    if (app) void syncHealthAuto();
  }, [app]);

  // "Sitno: ste na štarte?" (the planned start time) was tapped: the walk starts here, once; Back doesn't start it again.
  useEffect(() => {
    if (!app || !canRecord(app)) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get(START_PARAM) !== "1") return;
    q.delete(START_PARAM);
    const rest = q.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    void app.call("track.status").then(
      (s) => {
        if (!asRecording(s).recording) void start();
      },
      () => {}
    );
    // Only when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app]);

  // The running time moves on even while no new point comes (a rest on the summit).
  useEffect(() => {
    if (!status.recording) return;
    const id = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(id);
  }, [status.recording]);

  if (!app || !canRecord(app)) return null;

  async function start() {
    if (!app) return;
    setBusy(true);
    setNote(null);
    try {
      // With the walk's plan the app also shows the way ahead on the lock screen (Live Activity, app 1.1 on).
      const live = canLiveActivity(app) ? plan?.() : null;
      const got = (await app.call("track.start", live ? { slug, name, plan: live } : { slug, name })) as { state?: string; status?: unknown };
      if (got.state === "denied") setNote("denied");
      else {
        setStatus(asRecording(got.status));
        setNow(Date.now());
        track("walk_record", { trail: slug });
      }
    } catch {
      // The app did not answer: the button is simply there again.
    }
    setBusy(false);
  }

  async function stop() {
    if (!app) return;
    setBusy(true);
    try {
      const got = (await app.call("track.stop")) as { kept?: boolean; id?: string; endedAt?: number };
      setNote(got.kept ? "kept" : "short");
      if (got.kept) void autoSaveToHealth(got).then((r) => (r === "saved" || r === "already") && setNote("health"));
      setStatus({ recording: false });
    } catch {
      // As above.
    }
    setBusy(false);
  }

  const row = "flex flex-col gap-1 border-t border-[var(--border)] pt-3";
  const pill = "shrink-0 rounded-full border border-[var(--accent)] px-3 py-1 font-semibold text-[var(--accent)] disabled:opacity-50";

  if (status.recording) {
    const other = status.slug !== slug;
    return (
      <div className={row}>
        <div className="flex items-center justify-between gap-3">
          <strong className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--danger)] motion-safe:animate-pulse" />
            {t("Trasa sa zaznamenáva")}
          </strong>
          {/* This trip's walk ends with "Sme späť, ukončiť výlet" below (the done screen); another trip's can be ended here. */}
          {other && (
            <button type="button" onClick={stop} disabled={busy} className={pill}>
              {t("Ukončiť záznam")}
            </button>
          )}
        </div>
        <p className="tabular-nums" aria-live="off">
          {other ? t("Zaznamenáva sa iný výlet: {name}.", { name: status.name }) : summary(status, now, lang)}
        </p>
      </div>
    );
  }

  return (
    <div className={row}>
      <div className="flex items-center justify-between gap-3">
        <strong>{t("Záznam trasy")}</strong>
        <button type="button" onClick={start} disabled={busy} className={pill}>
          {t("Spustiť záznam")}
        </button>
      </div>
      <p className="text-[var(--muted)]" role="status">
        {note === "denied"
          ? t("Poloha je pre Túruj vypnutá v nastaveniach telefónu.")
          : note === "kept"
            ? t("Záznam je uložený v Mojich výletoch.")
            : note === "short"
              ? t("Záznam bol príliš krátky, neuložili sme ho.")
              : t("Túruj zapíše, kadiaľ ste išli, aj so zamknutým mobilom. Záznam si potom uložíte ako súbor GPX.")}
      </p>
      {note === "denied" && (
        <button type="button" onClick={() => void app.call("settings.open")} className="w-fit font-semibold text-[var(--accent)] underline">
          {t("Otvoriť nastavenia")}
        </button>
      )}
    </div>
  );
}

/** The walks recorded on this phone (iPhone app), read again when one ends or the app comes back; [] elsewhere. */
export function useWalkList(): NativeTrack[] {
  const app = useNativeApp();
  const [walks, setWalks] = useState<NativeTrack[]>([]);
  useEffect(() => {
    if (!app || !canRecord(app)) return;
    let gone = false;
    const read = () => app.call("track.list").then((list) => !gone && setWalks(asTracks(list)), () => {});
    void read();
    const offTrack = onNativeEvent("track", (d) => {
      if (d.recording !== true) void read();
    });
    const offFront = onNativeEvent("front", () => void read());
    return () => {
      gone = true;
      offTrack();
      offFront();
    };
  }, [app]);
  return walks;
}

/**
 * On Moje výlety: the walks recorded on this phone that no visit stands for, each to save as a GPX file or delete.
 * A walk on a visit's day shows with that place in Navštívené instead (one card per trip, Peter 1 Jan 2027).
 * Nothing when there are none.
 */
export function RecordedWalks() {
  const t = useT();
  const lang = useLang();
  const app = useNativeApp();
  const { visits } = useVisits();
  const [all, setWalks] = useState<NativeTrack[]>([]);
  const walks = walksWithoutVisit(all, visits);
  /** Per walk: what the last "Uložiť do aplikácie Zdravie" tap answered, or "saved" when it was in Health already. */
  const [health, setHealth] = useState<Record<string, HealthSave | "saving">>({});
  const withHealth = canSaveToHealth(app);

  const read = useCallback(() => {
    if (!app) return;
    app.call("track.list").then(
      (list) => {
        const got = asTracks(list);
        setWalks(got);
        if (!canSaveToHealth(app)) return;
        const since = healthAutoSince();
        for (const w of got) {
          void savedInHealth(w.id).then(async (yes) => {
            if (yes) return setHealth((h) => ({ ...h, [w.id]: "saved" }));
            // Switch on in Nastavenia: a walk that ended while this page was closed goes to Health now.
            if (!autoSaves(since, w.endedAt)) return;
            const state = await saveToHealth(w.id);
            setHealth((h) => ({ ...h, [w.id]: state === "already" ? "saved" : state }));
          });
        }
      },
      () => {}
    );
  }, [app]);

  useEffect(() => {
    if (!app) return;
    read();
    // A recording that just ended belongs in the list; so does one ended while the app was in the background.
    const offTrack = onNativeEvent("track", (d) => {
      if (d.recording !== true) read();
    });
    const offFront = onNativeEvent("front", read);
    return () => {
      offTrack();
      offFront();
    };
  }, [app, read]);

  if (!app || !canRecord(app) || walks.length === 0) return null;

  async function remove(w: NativeTrack) {
    if (!app) return;
    await app.call("track.delete", { id: w.id }).catch(() => {});
    read();
  }

  async function toHealth(w: NativeTrack) {
    setHealth((h) => ({ ...h, [w.id]: "saving" }));
    const state = await saveToHealth(w.id);
    setHealth((h) => ({ ...h, [w.id]: state === "already" ? "saved" : state }));
  }

  function healthNote(state: HealthSave | "saving" | undefined): string | null {
    if (state === "denied") return t("Zápis do aplikácie Zdravie je pre Túruj vypnutý: Zdravie → profil → Aplikácie → Túruj.");
    if (state === "unavailable") return t("Toto zariadenie nemá aplikáciu Zdravie.");
    if (state === "empty") return t("Záznam je príliš krátky na uloženie do aplikácie Zdravie.");
    if (state === "error" || state === "running") return t("Do aplikácie Zdravie sa to nepodarilo uložiť. Skúste znova.");
    return null;
  }

  return (
    <section aria-labelledby="recorded-walks" className="flex flex-col gap-3">
      <h2 id="recorded-walks" className="text-base font-bold">
        {t("Zaznamenané trasy")}
      </h2>
      <ul className="flex flex-col gap-3">
        {walks.map((w) => (
          <li key={w.id} className="flex flex-col gap-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--card-bg)] p-4 shadow-[var(--shadow-float)]">
            <div>
              <p className="font-display text-lg font-extrabold">{w.name}</p>
              <p className="text-sm text-[var(--muted)] tabular-nums">
                {formatDateSk(isoDayOf(w.startedAt), lang)} · {summary(w, w.endedAt ?? w.startedAt, lang)}
                {w.ascentM >= 10 ? ` · ${t("stúpanie {m} m", { m: Math.round(w.ascentM) })}` : ""}
              </p>
            </div>
            {/* GPX as the one button, Health and delete behind "⋯" (Peter 30 Dec 2026, option A): Health saves by itself
                when switched on, so it is a line here, and a button only while the walk is not in Health. */}
            <div className="flex gap-2">
              <button
                type="button"
                className={`${PILL_SOFT} flex-1`}
                onClick={() => {
                  track("walk_gpx", { trail: w.slug });
                  void app.call("track.share", { id: w.id }).catch(() => {});
                }}
              >
                <UiIcon name="download" size={18} />
                {t("Uložiť GPX")}
              </button>
              <MoreButton
                title={w.name}
                items={[
                  ...(withHealth && health[w.id] !== "saved" && health[w.id] !== "saving"
                    ? [{ label: t("Uložiť do aplikácie Zdravie"), icon: "heart" as const, onPick: () => void toHealth(w) }]
                    : []),
                  {
                    label: t("Odstrániť záznam"),
                    icon: "trash" as const,
                    onPick: () => void remove(w),
                    danger: { question: t("Odstrániť záznam výletu {name}?", { name: w.name }), yes: t("Áno, odstrániť") },
                  },
                ]}
              />
            </div>
            {withHealth && (health[w.id] === "saved" || health[w.id] === "saving") && (
              <p className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--ok)]" role="status">
                {health[w.id] === "saved" ? (
                  // A tap opens Apple's Health app (the app hands links that are not ours to the system; Peter 1 Jan 2027).
                  <a href="x-apple-health://" className="inline-flex min-h-11 items-center gap-1.5 hover:underline">
                    <UiIcon name="check" size={16} />
                    {t("Uložené v aplikácii Zdravie")}
                    <UiIcon name="chev" size={14} />
                  </a>
                ) : (
                  <span className="text-[var(--muted)]">{t("Ukladá sa…")}</span>
                )}
              </p>
            )}
            {withHealth && healthNote(health[w.id]) && (
              <p className="text-sm text-[var(--muted)]" role="status">
                {healthNote(health[w.id])}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
