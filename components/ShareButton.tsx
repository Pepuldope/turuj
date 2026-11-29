"use client";

import { useState } from "react";
import { longDay } from "@/lib/days";
import { sharePath, shareText } from "@/lib/links";
import type { WalkFacts } from "@/lib/links";
import type { DayPlan } from "@/lib/dayPlan";
import type { Closure, Difficulty } from "@/lib/types";
import { useTripSettings } from "@/lib/tripSettings";
import { useTripAccess } from "@/components/TripAccess";
import { sinceArrival, track } from "@/lib/analytics";
import { activeClosures } from "@/lib/closures";
import { clock } from "@/lib/zoned";
import { useLang, useT } from "@/lib/i18n";

export interface ShareInfo {
  slug: string;
  name: string;
  difficulty: Difficulty;
  familyFriendly: boolean;
  /** The walk as the trip page states it, for the message's facts line. */
  facts?: WalkFacts;
}

interface Props extends ShareInfo {
  plan: DayPlan | null;
  date: string | null;
  time: string | null;
  hikeMin: number;
  hasDrive: boolean;
  /** The trail's closure rules: a closed day gets a line in the message. */
  closures?: Closure[];
  label?: string;
  className?: string;
  /** After the share sheet closes or the text is copied. */
  onShared?: () => void;
}

/**
 * "Zdieľať výlet" (was "Poslať partii" until Peter, 2026-10-28: not everyone goes with a group): the phone's share sheet with a chat-ready plan and a link. Desktop falls back to copying.
 * Friends leave from different places (Peter, 2026-10-22), so what goes out is the day and the place where the walk
 * starts (car park or stop, with a map pin), never a made-up time or the sender's start; each friend's page works out their own departure.
 */
export function ShareButton({ plan, date, time, hasDrive, closures = [], label = "Zdieľať výlet", className, onShared, ...trip }: Props) {
  const { withKids } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const { transit, choice, stopPick, stop } = useTripAccess();
  const sender = useShareSend();

  async function share() {
    if (!plan || !date || !time) return;
    // The shared link keeps the bus pick when the sender goes by bus.
    const byStop = hasDrive && transit && stop !== null;
    const url = new URL(
      sharePath(trip.slug, { date, meet: clock(plan.hikeStart), transit: byStop, withKids, pick: byStop ? stopPick : choice }, lang),
      window.location.origin
    ).toString();
    const text = shareText({
      name: trip.name,
      dayLabel: longDay(date, lang),
      withKids,
      closedOnDay: activeClosures(closures, date).length > 0,
      facts: trip.facts,
      url,
    }, lang);
    sender.send({ text, url, slug: trip.slug, onShared });
  }

  return (
    <>
      <button type="button" onClick={share} disabled={!plan} className={className}>
        {sender.copied ? t("Skopírované, vložte do chatu") : t(label)}
      </button>
      {sender.box}
    </>
  );
}

/** A computer with a mouse: its share sheet (Windows, macOS) shows apps but never the link, so it gets the copy box instead. */
function onComputer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/**
 * Sends a plan: a phone opens its share sheet; a computer copies the whole message at once and shows the link with
 * "Kopírovať odkaz" under the button, plus the system's own sheet as "Ďalšie možnosti" where there is one (Peter's
 * testers, 29 Nov 2026: on a PC sharing showed no link at all). `box` goes right under the button.
 */
export function useShareSend() {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState<{ text: string; url: string; slug: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  async function copy(text: string, slug: string, what: "copy" | "link"): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      track("share_sent", { trail: slug, how: what, took: sinceArrival() });
      return true;
    } catch {
      return false;
    }
  }

  async function send({ text, url, slug, onShared }: { text: string; url: string; slug: string; onShared?: () => void }) {
    // The URL is already the text's last line; passing it twice duplicates it in most chat apps.
    track("share", { trail: slug, took: sinceArrival() });
    if (navigator.share && !onComputer()) {
      try {
        await navigator.share({ text });
        track("share_sent", { trail: slug, how: "sheet", took: sinceArrival() });
        onShared?.();
      } catch {
        // Closed the sheet: nothing to do.
      }
      return;
    }
    setShown({ text, url, slug });
    setLinkCopied(false);
    if (await copy(text, slug, "copy")) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      onShared?.();
    }
  }

  const box = shown && (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-3 text-sm">
      <p className="text-[13px] text-[var(--muted)]">{t(copied ? "Celý plán je skopírovaný. Vložte ho do chatu alebo pošlite len odkaz:" : "Pošlite tento odkaz:")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          readOnly
          value={shown.url}
          aria-label={t("Odkaz na plán")}
          onFocus={(e) => e.currentTarget.select()}
          className="font-data min-w-0 flex-1 basis-48 truncate rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-[13px]"
        />
        <button
          type="button"
          onClick={async () => {
            if (await copy(shown.url, shown.slug, "link")) {
              setLinkCopied(true);
              setTimeout(() => setLinkCopied(false), 2500);
            }
          }}
          className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-2 font-bold text-[var(--accent-contrast)]"
        >
          {t(linkCopied ? "Skopírované" : "Kopírovať odkaz")}
        </button>
      </div>
      {typeof navigator !== "undefined" && !!navigator.share && (
        <button
          type="button"
          onClick={() => navigator.share({ text: shown.text }).catch(() => undefined)}
          className="w-fit text-[13px] font-semibold text-[var(--accent)] underline underline-offset-[3px]"
        >
          {t("Ďalšie možnosti zdieľania")}
        </button>
      )}
    </div>
  );
  return { send, copied, box };
}
