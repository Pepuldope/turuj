"use client";

import { useModalFocus } from "@/lib/dialogFocus";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "@/components/UiIcon";
import { useLeave } from "@/lib/usePresence";
import { useScrollLock } from "@/lib/useScrollLock";
import { shareDay } from "@/lib/days";
import { sharePath, shareText } from "@/lib/links";
import type { WalkFacts } from "@/lib/links";
import type { DayPlan } from "@/lib/dayPlan";
import type { Closure, Difficulty } from "@/lib/types";
import { useTripSettings } from "@/lib/tripSettings";
import { useTripAccess } from "@/components/TripAccess";
import { sinceArrival, track } from "@/lib/analytics";
import { activeClosures } from "@/lib/closures";
import { clock } from "@/lib/zoned";
import { walkMinutes } from "@/lib/walkFacts";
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
  /** A row in a list card (the saved plan's card, Peter 2 Jan 2027: share alone under the card looked small and lost): this line under the label. */
  row?: string;
}

/**
 * "Zdieľať výlet" (was "Poslať partii" until Peter, 2026-10-28: not everyone goes with a group): the phone's share sheet with a chat-ready plan and a link. Desktop falls back to copying.
 * Friends leave from different places (Peter, 2026-10-22), so what goes out is the day and the place where the walk
 * starts (car park or stop, with a map pin), never a made-up time or the sender's start; each friend's page works out their own departure.
 */
export function ShareButton({ plan, date, time, hasDrive, closures = [], label = "Zdieľať výlet", className, onShared, row, ...trip }: Props) {
  const { withKids, today } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const { transit, choice, stopPick, stop, walk } = useTripAccess();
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
      dayLabel: shareDay(date, today ?? date, lang),
      withKids,
      closedOnDay: activeClosures(closures, date).length > 0,
      // The walk the page shows (the chosen car park or stop, kids' pace when on), not the route's bare numbers (report 38, J5:
      // the message said 1 h 15 next to "(s deťmi)" while the plan said 1 h 40).
      facts: walk.m > 0 ? { distanceM: walk.m, walkMin: walkMinutes(walk, withKids), ascentM: walk.ascentM } : trip.facts,
      url,
    }, lang);
    sender.send({ text, url, slug: trip.slug, onShared });
  }

  return (
    <>
      {row !== undefined ? (
        <button type="button" onClick={share} disabled={!plan} className={className}>
          <UiIcon name="share" size={18} className="shrink-0 text-[var(--muted)]" />
          <span className="min-w-0 flex-1 text-left leading-tight">
            <span className="block text-[15px] font-semibold">{t(label)}</span>
            <span className="block text-[13px] text-[var(--muted)]">{t(row)}</span>
          </span>
          <UiIcon name="chev" size={18} className="shrink-0 text-[var(--muted)]" />
        </button>
      ) : (
        <button type="button" onClick={share} disabled={!plan} className={className}>
          <UiIcon name="share" size={18} />
          {t(label)}
        </button>
      )}
      {sender.box}
    </>
  );
}

/** A computer with a mouse: its share sheet (Windows, macOS) shows apps but never the link, so it gets the share window instead. */
function onComputer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";

/** The apps in the share window, each a web address that opens it with the message filled in. */
const APPS: { id: string; name: string; bg: string; svg: string; href: (text: string, url: string, subject: string) => string }[] = [
  {
    id: "whatsapp",
    name: "WhatsApp",
    bg: "#25D366",
    svg: '<path d="M12 3.2a8.7 8.7 0 0 0-7.5 13.1L3.3 20.8l4.6-1.2A8.7 8.7 0 1 0 12 3.2z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.1 7.6c-.3 0-.7.1-.9.5-.3.4-.9 1-.9 2.3s.9 2.6 1.1 2.8c.1.2 1.8 2.9 4.5 3.9 2.2.9 2.7.7 3.2.7s1.5-.6 1.7-1.2c.2-.6.2-1.1.1-1.2l-.5-.3-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4z" fill="#fff"/>',
    href: (text) => `https://wa.me/?text=${encodeURIComponent(text)}`,
  },
  {
    id: "facebook",
    name: "Facebook",
    bg: "#1877F2",
    svg: '<path d="M14 21v-8h2.8l.5-3.2H14V7.9c0-.9.4-1.6 1.7-1.6h1.7V3.5A20 20 0 0 0 15 3.3c-2.5 0-4.1 1.5-4.1 4.2v2.3H8.2V13h2.7v8z" fill="#fff"/>',
    href: (_text, url) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
  },
  {
    id: "telegram",
    name: "Telegram",
    bg: "#2AABEE",
    svg: '<path d="m4 11.6 14.6-5.7c.7-.2 1.3.2 1.1 1.1l-2.5 11.7c-.2.8-.7 1-1.4.6l-3.8-2.8-1.8 1.8c-.2.2-.4.3-.8.3l.3-3.9 7-6.4c.3-.3-.1-.4-.5-.2l-8.7 5.5-3.7-1.2c-.8-.2-.8-.8.2-1.2z" fill="#fff"/>',
    href: (text, url) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text.replace(url, "").trim())}`,
  },
  {
    id: "email",
    name: "E-mail",
    bg: "#5f6b7a",
    svg: '<rect x="3.5" y="5.5" width="17" height="13" rx="2" fill="none" stroke="#fff" stroke-width="2"/><path d="m4 7 8 6 8-6" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>',
    href: (text, _url, subject) => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
  },
];

/**
 * Sends a plan: a phone opens its share sheet; a computer opens a share window like YouTube's (Peter, 29 Nov 2026):
 * a row of apps, then the link with "Kopírovať" (testers: on a PC sharing showed no link at all). `box` is the window,
 * drawn on the page's body; put it anywhere next to the button.
 */
export function useShareSend() {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState<{ text: string; url: string; slug: string; subject: string } | null>(null);

  async function send({ text, url, slug, subject, onShared }: { text: string; url: string; slug: string; subject?: string; onShared?: () => void }) {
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
    setCopied(false);
    setShown({ text, url, slug, subject: subject ?? text.split("\n")[0] });
    onShared?.();
  }

  const box = shown && typeof document !== "undefined" && createPortal(
    <ShareWindow
      shown={shown}
      copied={copied}
      onCopy={async () => {
        try {
          await navigator.clipboard.writeText(shown.url);
          track("share_sent", { trail: shown.slug, how: "link", took: sinceArrival() });
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        } catch {
          // No clipboard: the link stays selected in its box for Ctrl+C.
          document.querySelector<HTMLInputElement>("[data-share-link]")?.select();
        }
      }}
      onClose={() => setShown(null)}
      t={t}
    />,
    document.body
  );
  return { send, box };
}

function ShareWindow({
  shown,
  copied,
  onCopy,
  onClose,
  t,
}: {
  shown: { text: string; url: string; slug: string; subject: string };
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
  t: ReturnType<typeof useT>;
}) {
  const { state: motion, leave } = useLeave();
  const close = () => leave(onClose);
  useScrollLock();
  // Tab stays in the window; closing gives the focus back to the button that opened it (C98).
  const dlg = useRef<HTMLDivElement>(null);
  useModalFocus(dlg);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave(onClose);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, onClose]);
  const more = typeof navigator !== "undefined" && !!navigator.share;
  return (
    <div ref={dlg} role="dialog" aria-modal="true" aria-label={t("Zdieľať")} className="fixed inset-0 z-50 grid place-items-center p-4 outline-none">
      <div data-state={motion} className="pres pres-backdrop absolute inset-0 touch-none bg-black/45" onClick={close} />
      <div data-state={motion} className="pres pres-pop relative flex w-full max-w-[460px] flex-col gap-5 rounded-[var(--radius-card)] bg-[var(--card-bg)] p-5 shadow-[var(--shadow-float)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">{t("Zdieľať")}</h2>
          <button type="button" onClick={close} aria-label={t("Zavrieť")} className={`-m-2 grid h-10 w-10 place-items-center rounded-full hover:bg-[var(--border)] ${focusRing}`}>
            <UiIcon name="close" size={18} />
          </button>
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-3">
          {APPS.map((app) => (
            <li key={app.id}>
              <a
                href={app.href(shown.text, shown.url, shown.subject)}
                target={app.id === "email" ? undefined : "_blank"}
                rel="noopener noreferrer"
                onClick={() => track("share_sent", { trail: shown.slug, how: app.id, took: sinceArrival() })}
                className={`group flex w-[68px] flex-col items-center gap-1.5 rounded-xl text-xs font-semibold ${focusRing}`}
              >
                <span
                  aria-hidden
                  className="grid h-14 w-14 place-items-center rounded-full transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
                  style={{ background: app.bg }}
                  // Constant markup from APPS above, no user data.
                  dangerouslySetInnerHTML={{ __html: `<svg width="28" height="28" viewBox="0 0 24 24">${app.svg}</svg>` }}
                />
                {app.name}
              </a>
            </li>
          ))}
          {more && (
            <li>
              <button
                type="button"
                onClick={() => navigator.share({ text: shown.text }).then(() => track("share_sent", { trail: shown.slug, how: "sheet", took: sinceArrival() })).catch(() => undefined)}
                className={`group flex w-[68px] flex-col items-center gap-1.5 rounded-xl text-xs font-semibold ${focusRing}`}
              >
                <span aria-hidden className="grid h-14 w-14 place-items-center rounded-full border border-[var(--border)] text-[var(--foreground)] transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none">
                  <svg width="24" height="24" viewBox="0 0 24 24">
                    <circle cx="5.5" cy="12" r="1.9" fill="currentColor" />
                    <circle cx="12" cy="12" r="1.9" fill="currentColor" />
                    <circle cx="18.5" cy="12" r="1.9" fill="currentColor" />
                  </svg>
                </span>
                {t("Viac")}
              </button>
            </li>
          )}
        </ul>
        <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] py-1.5 pr-1.5 pl-3">
          <input
            readOnly
            data-share-link
            value={shown.url}
            aria-label={t("Link na výlet")}
            onFocus={(e) => e.currentTarget.select()}
            className="font-data min-w-0 flex-1 truncate bg-transparent text-[13.5px] outline-none"
          />
          <button
            type="button"
            onClick={onCopy}
            className={`shrink-0 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-contrast)] ${focusRing}`}
          >
            {t(copied ? "Skopírované" : "Kopírovať")}
          </button>
        </div>
      </div>
    </div>
  );
}
