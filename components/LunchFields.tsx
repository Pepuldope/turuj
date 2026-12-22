"use client";

import { useId, useState } from "react";
import { useT } from "@/lib/i18n";
import { LUNCH_MAX, LUNCH_STEP, lunchLength, lunchOutside } from "@/lib/lunch";
import type { LunchPick } from "@/components/StopsRow";

const box =
  "flex h-11 shrink-0 items-center overflow-hidden rounded-xl border border-[var(--card-edge)] bg-[var(--card-bg)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-[var(--accent)]";
const row = "flex w-full items-center justify-between gap-3";
const label = "text-[13px] font-semibold text-[var(--muted)]";

/** When to eat, to the minute (Peter, 22 Dec 2026); at the goal until a time is set. */
export function LunchTime({ lunch, at, onPick }: { lunch: LunchPick; at: string | undefined; onPick: (at: string | undefined) => void }) {
  const t = useT();
  const id = useId();
  const outside = lunchOutside(at, lunch.from, lunch.to);
  return (
    <div className="flex w-full flex-col gap-1">
      <div className={row}>
        <label htmlFor={id} className={label}>
          {t("Kedy")}
        </label>
        <span className={box}>
          <input
            id={id}
            type="time"
            aria-label={t("Kedy obed")}
            value={at ?? lunch.goalTime}
            onChange={(e) => onPick(e.target.value || undefined)}
            // 16 px at least: an iPhone zooms into a smaller-text field when it is tapped.
            className="font-data h-full w-[8.5rem] cursor-pointer bg-transparent px-3 text-center text-[1.35rem] font-semibold outline-none"
          />
        </span>
      </div>
      {!at ? (
        <p className="text-[13px] text-[var(--muted)]">{t("Teraz v cieli. Ťuknite na čas a nastavte si vlastný.")}</p>
      ) : (
        <p className={`text-[13px] ${outside ? "text-[var(--warn)]" : "text-[var(--muted)]"}`}>
          {outside && (outside === "before" ? t("To je pred začiatkom túry ({t}), rátame obed na začiatku.", { t: lunch.from }) : t("To je po konci túry ({t}), rátame obed na konci.", { t: lunch.to }))}{" "}
          <button type="button" onClick={() => onPick(undefined)} className="cursor-pointer py-1 font-semibold text-[var(--accent)] underline underline-offset-2">
            {t("Radšej v cieli")}
          </button>
        </p>
      )}
    </div>
  );
}

/** How long the lunch takes: − and + by 5 minutes, or a typed number. */
export function LunchLength({ min, onSet }: { min: number; onSet: (min: number) => void }) {
  const t = useT();
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    const n = parseInt(typed, 10);
    if (Number.isFinite(n)) onSet(lunchLength(n));
    setTyped(null);
  };
  const step = (dir: 1 | -1) => onSet(lunchLength((Math.round(min / LUNCH_STEP) + dir) * LUNCH_STEP));
  const btn =
    "grid h-11 w-11 shrink-0 cursor-pointer place-items-center text-[1.4rem] leading-none font-bold text-[var(--accent)] hover:bg-[var(--segment-bg)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-default disabled:opacity-35";
  return (
    <div className={row}>
      <label htmlFor={id} className={label}>
        {t("Ako dlho")}
      </label>
      <span className={box}>
        <button type="button" className={btn} onClick={() => step(-1)} disabled={min <= LUNCH_STEP} aria-label={t("O 5 minút kratšie")}>
          −
        </button>
        <span className="flex items-baseline gap-1">
          <input
            id={id}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={typed ?? String(min)}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 3))}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                step(e.key === "ArrowUp" ? 1 : -1);
              }
            }}
            className="font-data w-[3ch] bg-transparent text-right text-[1.35rem] font-semibold outline-none"
          />
          <span className="text-sm font-semibold text-[var(--muted)]">min</span>
        </span>
        <button type="button" className={btn} onClick={() => step(1)} disabled={min >= LUNCH_MAX} aria-label={t("O 5 minút dlhšie")}>
          +
        </button>
      </span>
    </div>
  );
}
