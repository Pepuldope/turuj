"use client";

import { useMemo, useState } from "react";
import { BAD_SKY_LABEL, badSkySvg } from "@/lib/weatherIcons";
import type { BadSky } from "@/lib/weather";
import { addDaysIso, dayStrip, isoDate, shortDate, shortDay } from "@/lib/days";
import { markHomeDay, useTripSettings } from "@/lib/tripSettings";
import { Reveal } from "@/components/Reveal";
import { UiIcon } from "@/components/UiIcon";
import { track } from "@/lib/analytics";
import { useLang, useT } from "@/lib/i18n";
import type { Lang } from "@/lib/lang";

const MONTHS = ["január", "február", "marec", "apríl", "máj", "jún", "júl", "august", "september", "október", "november", "december"];
const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "október", or "október – november" when the strip runs into the next month. */
function stripMonths(first: string, last: string, lang: Lang): string {
  const names = lang === "en" ? EN_MONTHS : MONTHS;
  const a = names[Number(first.slice(5, 7)) - 1];
  const b = names[Number(last.slice(5, 7)) - 1];
  return a === b ? a : `${a} – ${b}`;
}

interface Props {
  /** Trip pages always plan a day, so the choice there can't be cleared. */
  variant?: "home" | "trip";
  /** Trip page: the day being planned even when none was picked. */
  activeDate?: string | null;
  /** Trip page: days whose walk gets rain, snow, fog or a storm, drawn under the day in the strip. */
  dayWeather?: Record<string, BadSky>;
  /** Called once a day is picked (not when "Iný deň" only opens the strip): the home chip row closes. */
  onPicked?: () => void;
}

const segment = "grid grid-cols-3 gap-[3px] rounded-xl bg-[var(--segment-bg)] p-[3px]";
const segBtn = (on: boolean) =>
  `inline-flex items-center justify-center gap-1.5 rounded-[10px] px-2 py-2 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
    on ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"
  }`;

/** The day's date next to "Dnes" / "Zajtra" ("16. 11.", never split over two lines). Only drawn once the browser knows today (days), like the rest of the chips, and only in Slovak: "Tomorrow 16 Nov" does not fit a 390 px segment. */
function ChipDate({ iso, lang }: { iso: string; lang: Lang }) {
  return <span className="text-[12px] font-medium whitespace-nowrap opacity-80">{shortDate(iso, lang).replaceAll(" ", "\u00a0")}</span>;
}

/** The day: Dnes, Zajtra, or Iný deň (two weeks to tap, and the full calendar). */
export function FilterChips({ variant = "home", activeDate, dayWeather, onPicked }: Props) {
  const { date, today, update } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const [stripOpen, setStripOpen] = useState(false);
  const current = variant === "trip" ? (activeDate ?? date) : date;
  const days = useMemo(() => {
    if (!today) return null;
    const now = new Date();
    return {
      today: isoDate(now),
      tomorrow: addDaysIso(isoDate(now), 1),
      strip: dayStrip(now, 14, lang),
    };
  }, [today, lang]);
  const other = current !== null && days !== null && current !== days.today && current !== days.tomorrow;
  const showStrip = days !== null && stripOpen;

  function pick(iso: string, day: "dnes" | "zajtra" | "iny" = "iny") {
    // A day is always picked, one at a time: a second tap on it keeps it (Peter, 16 Nov; it used to un-pick it).
    setStripOpen(false);
    if (iso !== date) track("day_pick", { day });
    update({ date: iso });
    markHomeDay(iso);
    onPicked?.();
  }

  // "Iný deň" is picked at once (the day after tomorrow), then the strip lets you move it.
  function openOther() {
    if (!days) return;
    if (!other) {
      const next = days.strip.find((d) => d.iso !== days.today && d.iso !== days.tomorrow);
      if (next) {
        update({ date: next.iso });
        markHomeDay(next.iso);
        track("day_pick", { day: "iny" });
      }
      setStripOpen(true);
      return;
    }
    setStripOpen((v) => !v);
  }

  // The date input itself takes the tap (Peter, 2026-10-28: a hidden input opened from a button did
  // nothing on some phones). Chrome on a computer only opens it from the little icon, so ask for the picker too.
  function openCalendar(el: HTMLInputElement) {
    try {
      el.showPicker();
    } catch {
      // Not supported or already open: the tap on the input opens it.
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t("Deň výletu")} className={segment}>
        <button type="button" aria-pressed={!!days && current === days.today} onClick={() => days && pick(days.today, "dnes")} className={segBtn(!!days && current === days.today)}>
          {t("Dnes")}
          {days && lang === "sk" && <ChipDate iso={days.today} lang={lang} />}
        </button>
        <button type="button" aria-pressed={!!days && current === days.tomorrow} onClick={() => days && pick(days.tomorrow, "zajtra")} className={segBtn(!!days && current === days.tomorrow)}>
          {t("Zajtra")}
          {days && lang === "sk" && <ChipDate iso={days.tomorrow} lang={lang} />}
        </button>
        <button
          type="button"
          aria-pressed={other}
          aria-expanded={showStrip}
          onClick={openOther}
          className={segBtn(other)}
        >
          {/* On a narrow phone the picked date ("St 14. 10.") needs the icon's room to stay on one line. */}
          <span className={other ? "hidden min-[380px]:inline-flex" : "inline-flex"}>
            <UiIcon name="cal" size={15} />
          </span>
          {other && current ? shortDay(current, lang) : t("Iný deň")}
        </button>
      </div>

      <Reveal open={showStrip}>
        {days && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[12.5px] font-bold text-[var(--muted)]">
            <span className="capitalize">{stripMonths(days.strip[0].iso, days.strip[days.strip.length - 1].iso, lang)}</span>
            {/* The date input is invisible (opacity-0), so the label draws its focus ring. */}
            <span className="relative -my-2 rounded-md py-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--accent)]">
              <span aria-hidden="true" className="inline-flex items-center gap-0.5 font-bold text-[var(--accent)]">
                {t("Celý kalendár")} <UiIcon name="chev" size={13} />
              </span>
              <input
                type="date"
                aria-label={t("Celý kalendár")}
                min={days.today}
                value={current ?? ""}
                onClick={(e) => openCalendar(e.currentTarget)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  track("day_pick", { day: "iny" });
                  update({ date: e.target.value });
                  markHomeDay(e.target.value);
                }}
                // 16 px: an iPhone zooms the page into a smaller-text field when it is tapped (the field itself is invisible).
                className="absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none text-base opacity-0"
              />
            </span>
          </div>
          <div role="listbox" aria-label={t("Vyberte deň")} className="flex gap-[5px] overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {days.strip.map((d) => {
              const on = current === d.iso;
              return (
                <button
                  key={d.iso}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    if (d.iso !== current) track("day_pick", { day: d.iso === days.today ? "dnes" : d.iso === days.tomorrow ? "zajtra" : "iny" });
                    update({ date: d.iso });
                    markHomeDay(d.iso);
                  }}
                  className={`flex w-[42px] shrink-0 flex-col items-center gap-px rounded-[11px] border py-1.5 ${
                    on
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]"
                      : d.weekend
                        ? "border-transparent bg-[var(--accent-soft)]"
                        : "border-[var(--border)] bg-[var(--card-bg)]"
                  }`}
                >
                  <span className={`text-[11px] font-semibold ${on ? "" : "text-[var(--muted)]"}`}>{d.weekday}</span>
                  <span className="font-data text-[17px] leading-tight font-bold">{d.day}</span>
                  {dayWeather?.[d.iso] && (
                    <svg
                      viewBox="0 0 24 24"
                      width={20}
                      height={20}
                      role="img"
                      aria-label={t(BAD_SKY_LABEL[dayWeather[d.iso]])}
                      // Constant markup from lib/weatherIcons.ts, no user data.
                      dangerouslySetInnerHTML={{ __html: badSkySvg(dayWeather[d.iso], on) }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
        )}
      </Reveal>
    </div>
  );
}

const chip = (on: boolean) =>
  `inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
    on ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]" : "border-[var(--card-edge)] bg-[var(--card-bg)] text-[var(--foreground)]"
  }`;

/**
 * Home's "Kedy" and "S deťmi" chips (outside review A33, Peter 10 Dec 2026 picked the chip row over hiding the
 * kids icon): the list's times follow the day and the kids' pace, as the trip page does. The day chip opens the
 * usual Dnes / Zajtra / Iný deň choice; S deťmi is the same setting as the trip page's "Idete s deťmi?".
 */
export function HomeChips() {
  const { date, today, withKids, update } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const now = today ? isoDate(new Date()) : null;
  const label = !date || !now ? t("Kedy") : date === now ? t("Dnes") : date === addDaysIso(now, 1) ? t("Zajtra") : shortDay(date, lang);
  const named = !!date && !!now && (date === now || date === addDaysIso(now, 1));
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t("Kedy a s kým")} className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={chip(open)}>
          <UiIcon name="cal" size={16} />
          {label}
          {named && date && lang === "sk" && <ChipDate iso={date} lang={lang} />}
          <UiIcon name="down" size={14} />
        </button>
        <button type="button" aria-pressed={withKids} onClick={() => update({ withKids: !withKids, easier: !withKids })} className={chip(withKids)}>
          <UiIcon name="kid" size={18} />
          {t("S deťmi")}
          {withKids && <UiIcon name="check" size={14} />}
        </button>
      </div>
      <Reveal open={open}>
        <FilterChips variant="home" onPicked={() => setOpen(false)} />
      </Reveal>
    </div>
  );
}

/**
 * "Idete s deťmi?" with what turning it on does (Peter: the line says what the switch does, not its state).
 * The one "slower" question (Peter, 2026-10-27, A12): it adds time on the trail and keeps the home list
 * to kid-friendly trips. The list says so (`forList`); a trip page only changes the time.
 */
export function KidsRow({ forList = false, boxed = false }: { forList?: boolean; /** Its own box, styled like the plan's "Vyrážate z" row (Peter, 2026-11-13): for the route step. */ boxed?: boolean }) {
  const { withKids, update } = useTripSettings();
  const t = useT();
  const sw = <Switch on={withKids} label={t("Idete s deťmi")} onChange={(on) => update({ withKids: on, easier: on })} />;
  if (boxed) {
    return (
      <div className="flex min-h-[60px] items-center gap-3 rounded-xl bg-[var(--segment-bg)] py-2 pr-3 pl-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]">
          <UiIcon name="kid" size={20} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-base leading-snug font-bold">{t("Idete s deťmi?")}</span>
          <span data-plan-hint className="text-[12.5px] leading-snug text-[var(--muted)]">{t("Prispôsobíme čas trasy.")}</span>
        </span>
        {sw}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2.5">
      <span className="inline-flex text-[var(--accent)]">
        <UiIcon name="kid" size={22} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14.5px] font-bold">{t("Idete s deťmi?")}</span>
        <span data-plan-hint={forList ? undefined : ""} className="text-[12.5px] text-[var(--muted)]">{forList ? t("Viac času na trase a len trasy vhodné pre deti.") : t("Prispôsobíme čas trasy.")}</span>
      </span>
      {sw}
    </div>
  );
}

/** A plain on/off switch, as on phones. */
export function Switch({ on, label, onChange, small = false }: { on: boolean; label: string; onChange: (on: boolean) => void; small?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative shrink-0 rounded-full transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
        small ? "h-[22px] w-9" : "h-7 w-[46px]"
      } ${on ? "bg-[var(--accent)]" : "bg-[#cfd5de]"}`}
    >
      <span
        className={`absolute top-[3px] left-[3px] rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${small ? "h-4 w-4" : "h-[22px] w-[22px]"} ${
          on ? (small ? "translate-x-[14px]" : "translate-x-[18px]") : ""
        }`}
      />
    </button>
  );
}
