"use client";

import { useModalFocus } from "@/lib/dialogFocus";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activeClosures } from "@/lib/closures";
import { shortDate, weekdayInSentence } from "@/lib/days";
import { useLang, useT } from "@/lib/i18n";
import { cancelPlan, movePlan } from "@/lib/movePlan";
import type { AnswerFrom } from "@/lib/movePlan";
import type { SavedTrip } from "@/lib/savedTrips";
import { useSavedTrips } from "@/lib/savedTrips";
import { useTripSettings } from "@/lib/tripSettings";
import { useLeave } from "@/lib/usePresence";
import { useScrollLock } from "@/lib/useScrollLock";
import { DayCalendar } from "@/components/DayCalendar";
import { UiIcon } from "@/components/UiIcon";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
const btn = `inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-full px-3 text-[15px] whitespace-nowrap ${focus}`;
const second = `${btn} bg-[var(--card-bg)] font-bold hover:brightness-95`;

/**
 * A plan whose day has passed (C229): "Boli ste tam …?" with its answers. Peter 1 Jan 2027 (option A in the design
 * story/2026-12-30-saved-trips-buttons-canvas, page "Boli ste tam? box"): the old "Boli sme tu / Iný deň / Zrušiť" read
 * unclear ("Iný deň" said nothing, "Zrušiť" looked like closing the box while it deleted the plan). Now a wide
 * "Áno, boli sme" on top, "Presunúť" (to another day) and "Zmazať plán" below in two equal halves; deleting asks
 * first, in the box itself. Used on the home strip, the trip page's visit row and the card in Moje výlety.
 */
export function PassedPlanAnswers({ trip, from, here = false, onWent }: { trip: SavedTrip; from: AnswerFrom; here?: boolean; onWent: () => void }) {
  const t = useT();
  const lang = useLang();
  const { remove } = useSavedTrips();
  const [moving, setMoving] = useState(false);
  const [asking, setAsking] = useState(false);

  // A pale blue box with a bright blue frame (Peter, 27 Nov 2026, option A, in all three places: under Save on the trip
  // page "its too easy to ignore"; it is an important question). Even padding; the buttons line up with the question.
  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-[var(--accent)] bg-[var(--accent-soft)] p-3.5">
        <p className="text-[15px] leading-snug font-semibold">
          {t(here ? "Boli ste tu" : "Boli ste tam")} {weekdayInSentence(trip.date, lang)}{" "}
          <b className="font-data whitespace-nowrap text-[17px]">{shortDate(trip.date, lang)}</b>?
        </p>
        <button type="button" onClick={onWent} className={`${btn} bg-[var(--accent)] font-bold text-[var(--accent-contrast)]`}>
          <UiIcon name="check" size={16} />
          <span>{t("Áno, boli sme")}</span>
        </button>
        {asking ? (
          <div className="flex flex-col gap-2" role="group" aria-label={t("Zmazať plán")}>
            <p className="text-[14px] leading-snug">{t("Zmazať tento plán? Výlet zmizne aj s pripomienkou.")}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => cancelPlan(trip, remove, from)} className={`${btn} bg-[var(--danger)] font-bold text-[var(--card-bg)]`}>
                <span>{t("Áno, zmazať")}</span>
              </button>
              <button type="button" onClick={() => setAsking(false)} className={second}>
                <span>{t("Nie, nechať")}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMoving(true)} className={second}>
              <UiIcon name="cal" size={15} />
              <span>{t("Presunúť")}</span>
            </button>
            <button type="button" onClick={() => setAsking(true)} className={`${second} text-[var(--danger)]`}>
              <UiIcon name="trash" size={15} />
              <span>{t("Zmazať plán")}</span>
            </button>
          </div>
        )}
      </div>
      {moving && createPortal(<MoveSheet trip={trip} from={from} onClose={() => setMoving(false)} />, document.body)}
    </>
  );
}

/**
 * "Iný deň": the page's own month calendar, from today on (the browser's date picker is a different thing in every
 * browser). The picked day shows its closure state from the rules saved with the plan, never "open". Moving keeps the
 * time, start and stops, and takes the evening reminder along (lib/movePlan.ts).
 */
export function MoveSheet({ trip, from, onClose }: { trip: SavedTrip; from: AnswerFrom; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const { today } = useTripSettings();
  const { patch } = useSavedTrips();
  const { state: motion, leave } = useLeave();
  const [day, setDay] = useState<string | null>(null);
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

  if (!today) return null;
  const closed = day !== null && trip.closures ? activeClosures(trip.closures, day).length > 0 : false;

  return (
    <div ref={dlg} role="dialog" aria-modal="true" aria-label={t("Na ktorý deň?")} className="fixed inset-0 z-50 grid place-items-center p-4 outline-none">
      <div data-state={motion} className="pres pres-backdrop absolute inset-0 touch-none bg-black/45" onClick={close} />
      <div data-state={motion} className="pres pres-pop relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[420px] flex-col gap-4 overflow-y-auto overscroll-contain rounded-[var(--radius-card)] bg-[var(--card-bg)] p-5 shadow-[var(--shadow-float)]">
        <div>
          <h2 className="text-lg font-extrabold">{t("Na ktorý deň?")}</h2>
          <p className="text-sm text-[var(--muted)]">
            {trip.name} · {t("odchod")} <span className="font-data text-base text-[var(--foreground)]">{trip.time}</span>
          </p>
        </div>
        <DayCalendar value={day} today={today} ahead onPick={setDay} />
        {day !== null &&
          (closed ? (
            <p className="flex items-start gap-1.5 text-[13.5px] font-semibold text-[var(--danger)]">
              <UiIcon name="warn" size={16} className="mt-0.5 shrink-0" />
              <span>{t("V deň výletu ({date}) je tu zatvorené", { date: shortDate(day, lang) })}</span>
            </p>
          ) : (
            <p className="text-[13.5px] text-[var(--muted)]">
              {trip.closures
                ? t("Na {date} bez známej uzávery, stav chodníka neoverený.", { date: shortDate(day, lang) })
                : t("Stav chodníka neoverený")}
            </p>
          ))}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={day === null}
            onClick={() => {
              if (day === null) return;
              movePlan(trip, day, patch, lang, from);
              close();
            }}
            className={`min-h-11 w-full rounded-full bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-contrast)] disabled:opacity-40 ${focus}`}
          >
            {day === null ? t("Vyberte deň") : t("Presunúť na {day}", { day: shortDate(day, lang) })}
          </button>
          <button type="button" onClick={close} className={`min-h-10 w-full rounded-full border border-[var(--border)] px-4 text-sm font-semibold ${focus}`}>
            {t("Späť")}
          </button>
        </div>
      </div>
    </div>
  );
}
