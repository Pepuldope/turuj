"use client";

import { useMemo } from "react";
import { LangLink, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";
import { customColourAt, readSaved, setActiveCustom, useSavedText } from "@/lib/customSaved";
import { useTripAccess } from "@/components/TripAccess";


/**
 * The route list's last rows (option A, Peter 23 Dec 2026): the custom routes saved on this device for this trip,
 * purple like the route page draws them, then "+ Vlastná trasa". Saved routes are read after the first draw
 * (localStorage), so the server and the first client draw agree.
 */
/** `page` is the place (main route's slug: path maps and saved routes are kept per place); `here` is the page open now,
 * a variant's slug on a variant page. */
export function CustomRouteRows({ page, here, slugs }: { page: string; here: string; slugs: string[] }) {
  const t = useT();
  const { customIndex } = useTripAccess();
  const text = useSavedText();
  const key = slugs.join(",");
  const saved = useMemo(() => {
    const mine = new Set(key.split(","));
    return text
      ? readSaved()
          .map((e, i) => ({ e, i }))
          .filter(({ e }) => mine.has(e.place))
          .reverse()
          .slice(0, 3)
      : [];
  }, [text, key]);
  return (
    <>
      {saved.map(({ e, i }) => {
        const on = customIndex === i;
        return (
          <li key={i} className="flex items-stretch">
            <LangLink
              href={`/trasa/${e.place}`}
              replace
              scroll={false}
              aria-current={on ? "page" : undefined}
              onClick={(ev) => {
                setActiveCustom(e.place, i);
                // Already on its trip page: picking it is enough, nothing to load.
                if (e.place === here) ev.preventDefault();
              }}
              className={`flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-1 pl-3 select-none ${on ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--segment-bg)]"}`}
            >
              <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full border-[3.5px] bg-[var(--card-bg)]" style={{ borderColor: customColourAt(i) }} />
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-bold">
                  {e.names?.length ? t("Body: {names}", { names: e.names.slice(0, 3).join(" → ") }) : t("Vaša trasa")}
                  <span className="rounded-full bg-[#7b3fb0]/12 px-1.5 py-px text-[11px] font-extrabold text-[#7b3fb0]">{t("vlastná")}</span>
                </span>
                <span className="text-[13px] text-[var(--muted)]">
                  {t("{n} km", { n: (Math.round(e.m / 100) / 10).toLocaleString("sk-SK") })} · {e.closed ? t("okruh") : e.back ? t("tam a späť") : t("bez návratu na štart")}
                </span>
              </span>
              <span className="font-data shrink-0 text-[16px]">{formatDuration(e.min)}</span>
            </LangLink>
            <LangLink
              href={`/trasa/${e.place}/vlastna?r=${i}`}
              className={`grid w-[72px] shrink-0 place-items-center border-l border-[var(--border)] text-[13px] font-bold text-[#7b3fb0] ${on ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--segment-bg)]"}`}
            >
              {t("Upraviť")}
            </LangLink>
          </li>
        );
      })}
      <li>
        <LangLink href={`/trasa/${page}/vlastna`} className="flex min-h-12 items-center gap-2.5 px-3 py-2 text-[#7b3fb0] select-none hover:bg-[var(--segment-bg)]">
          <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-dashed border-[#7b3fb0] text-[15px] leading-none font-extrabold">
            +
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-snug">
            <span className="text-[15px] font-extrabold">{t("Vlastná trasa")}</span>
            <span className="text-[13px] text-[var(--muted)]">{t("Vyberte miesta na mape, Túruj k nim nájde cestu")}</span>
          </span>
          <span aria-hidden>›</span>
        </LangLink>
      </li>
    </>
  );
}
