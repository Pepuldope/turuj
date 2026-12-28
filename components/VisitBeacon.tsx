"use client";

import { useEffect } from "react";
import { applyOptOut, countsHere, keepVisitMarks, track, whenPerson } from "@/lib/analytics";
import { addDay, earlierUse, LIFETIME_KEY, parseTally, slovakDay } from "@/lib/lifetimeVisits";
import { nativeApp } from "@/lib/nativeApp";

/** Set on the first counted page load inside the iPhone app; the app's storage goes when the app is deleted. */
const APP_FIRST = "turuj-app-first";
import { whenAccountKnown } from "@/lib/account";

/**
 * Tells the server "someone visited today" once per page load, after the first real tap, key, scroll or mouse move (see
 * app/api/visit/route.ts). Sends nothing in the body. Also where "?nepocitat=1"
 * switches counting off for this browser (lib/analytics.ts), as does a team account (lib/account.ts).
 */
export function VisitBeacon() {
  useEffect(() => {
    // Read before this visit stores anything: did the browser already use Túruj?
    let usedBefore = false;
    try {
      usedBefore = !localStorage.getItem(LIFETIME_KEY) && earlierUse(localStorage);
    } catch {
      // Storage blocked.
    }
    applyOptOut();
    // A signed-in team account opts this browser out (lib/account.ts) before the visit is sent.
    whenAccountKnown().then(() => {
      if (!countsHere()) return;
      // Only once a person taps, types, scrolls or moves the mouse: crawlers running the page never do.
      whenPerson(() => {
        try {
          if (!navigator.sendBeacon?.("/api/visit")) {
            fetch("/api/visit", { method: "POST", keepalive: true }).catch(() => {});
          }
        } catch {
          // Counting must never break the app.
        }
        // All-time visit days on this browser (lib/lifetimeVisits.ts): a new mark adds one to a plain counter.
        try {
          const prev = parseTally(localStorage.getItem(LIFETIME_KEY));
          const { tally, marks } = addDay(prev, slovakDay(Date.now()), usedBefore);
          if (tally !== prev) localStorage.setItem(LIFETIME_KEY, JSON.stringify(tally));
          keepVisitMarks(marks);
        } catch {
          // Storage blocked: not counted.
        }
        // First time inside the iPhone app on this phone: about one download (a reinstall counts again).
        try {
          if (nativeApp() && !localStorage.getItem(APP_FIRST)) {
            localStorage.setItem(APP_FIRST, "1");
            track("app_first_open");
          }
        } catch {
          // Storage blocked: not counted.
        }
      });
    });
  }, []);

  return null;
}
