"use client";

import { useMemo, useState } from "react";
import { UiIcon } from "@/components/UiIcon";
import { LangLink, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";
import { customColourAt, readSaved, removeSaved, setActiveCustom, useSavedText } from "@/lib/customSaved";

/**
 * "Moje výlety" (Peter 23 Dec 2026, answer 3 "Both"): every custom route saved on this device, newest first.
 * Tapping one opens its trip with the route picked, like its row in the trip's route list. Nothing shows when
 * none is saved. Sync with accounts comes later.
 */
export function SavedCustomRoutes() {
  const t = useT();
  const text = useSavedText();
  // A first tap on the bin asks, a second deletes (no browser dialog).
  const [asking, setAsking] = useState<number | null>(null);
  const saved = useMemo(
    () =>
      text
        ? readSaved()
            .map((e, i) => ({ e, i }))
            .reverse()
        : [],
    [text],
  );
  if (!saved.length) return null;
  return (
    <section className="mt-4 flex flex-col gap-3 border-t-2 border-[var(--border)] pt-6" aria-labelledby="vlastne-trasy">
      {/* Apart from the planned trips (Peter 23 Dec 2026: "it really is not the same"): a drawn route has no day yet.
          A day planned on one and saved with "Uložiť výlet" is a trip, and sits with the trips above. */}
      <div className="flex flex-col gap-0.5">
        <h2 id="vlastne-trasy" className="text-lg font-extrabold">{t("Vlastné trasy")}</h2>
        <p className="text-[13.5px] text-[var(--muted)]">{t("Trasy, ktoré ste si nakreslili na mape. Ešte to nie sú výlety: deň s trasou naplánujete, keď na ňu ťuknete.")}</p>
      </div>
      <ul className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
        {saved.map(({ e, i }) => {
          const label = e.names?.length ? t("Body: {names}", { names: e.names.slice(0, 3).join(" → ") }) : t("Vaša trasa");
          // Routes saved before placeName existed show their trip's address, capitalised.
          const place = e.placeName ?? e.place.charAt(0).toUpperCase() + e.place.slice(1).replace(/-/g, " ");
          return (
            <li key={`${i}-${e.place}`} className="flex items-stretch border-b border-[var(--border)] last:border-b-0">
              <LangLink
                href={`/trasa/${e.place}#krok-2`}
                onClick={() => setActiveCustom(e.place, i)}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 select-none hover:bg-[var(--segment-bg)]"
              >
                <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full border-[3.5px] bg-[var(--card-bg)]" style={{ borderColor: customColourAt(i) }} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-bold">{label}</span>
                  <span className="truncate text-[13px] text-[var(--muted)]">
                    {place} · {formatDuration(e.min)} · {t("{n} km", { n: (Math.round(e.m / 100) / 10).toLocaleString("sk-SK") })} · {e.closed ? t("okruh") : e.back ? t("tam a späť") : t("bez návratu na štart")}
                  </span>
                </span>
              </LangLink>
              <LangLink
                href={`/trasa/${e.place}/vlastna?r=${i}`}
                className="grid w-[72px] shrink-0 place-items-center border-l border-[var(--border)] text-[13px] font-bold text-[#7b3fb0] hover:bg-[var(--segment-bg)]"
              >
                {t("Upraviť")}
              </LangLink>
              <button
                type="button"
                onClick={() => (asking === i ? (removeSaved(i), setAsking(null)) : setAsking(i))}
                onBlur={() => setAsking((a) => (a === i ? null : a))}
                aria-label={asking === i ? t("Naozaj zmazať: {name}", { name: label }) : t("Zmazať trasu: {name}", { name: label })}
                className={`grid shrink-0 cursor-pointer place-items-center border-l border-[var(--border)] text-[13px] font-bold ${asking === i ? "w-[84px] bg-[#b3261e] text-white" : "w-12 text-[var(--muted)] hover:bg-[var(--segment-bg)] hover:text-[var(--foreground)]"}`}
              >
                {asking === i ? t("Zmazať") : <UiIcon name="trash" size={18} />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[13px] text-[var(--muted)]">{t("Uložené v tomto zariadení")}</p>
    </section>
  );
}
