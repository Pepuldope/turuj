"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { UiIcon } from "@/components/UiIcon";
import { tripsCount } from "@/lib/format";
import { haversineM } from "@/lib/geo";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
import { suggestTowns } from "@/lib/townSuggest";
import { useUserLocation } from "@/lib/userLocation";

interface FindTown {
  id: string;
  name: string;
  location: { lat: number; lon: number };
  hour: number;
}

/** The town closest to a point, straight line. */
function closestTown<T extends FindTown>(towns: T[], p: { lat: number; lon: number }): T | null {
  let best: T | null = null;
  let bestM = Infinity;
  for (const town of towns) {
    const m = haversineM(p, town.location);
    if (m < bestM) {
      bestM = m;
      best = town;
    }
  }
  return best;
}

/** The search box of /vylety-z: type a town, or let the location pick the closest one; its page is one tap away. */
export function TownFinder({ towns }: { towns: FindTown[] }) {
  const t = useT();
  const lang = useLang();
  const id = useId();
  const [q, setQ] = useState("");
  const found = suggestTowns(q, towns, 6);
  const typed = q.trim().length >= 2;
  const router = useRouter();
  const { status, fix, message, locate } = useUserLocation();
  // Only a tap here moves on to a town page, not a fix that was already there from the home page.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || !fix) return;
    const town = closestTown(towns, fix);
    if (town) router.push(langPath(lang, `/vylety-z/${town.id}`));
  }, [asked, fix, towns, router, lang]);
  return (
    <div className="flex flex-col gap-2 lg:max-w-xl">
      <label htmlFor={id} className="text-sm font-semibold">
        {t("Odkiaľ vyrážate?")}
      </label>
      <span className="flex h-12 items-center gap-2 rounded-xl border border-[var(--card-edge)] bg-[var(--card-bg)] px-3.5 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-[var(--accent)]">
        <UiIcon name="search" size={20} className="shrink-0 text-[var(--muted)]" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Napíšte mesto")}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none"
        />
      </span>
      <div aria-live="polite">
        {found.length > 0 && (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            {found.map((town) => (
              <li key={town.id}>
                <LangLink href={`/vylety-z/${town.id}`} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2 hover:bg-[var(--segment-bg)]">
                  <span className="font-bold">{town.name}</span>
                  <span className="shrink-0 text-[13px] text-[var(--muted)]">{t("{n} do hodiny", { n: tripsCount(town.hour, lang) })}</span>
                </LangLink>
              </li>
            ))}
          </ul>
        )}
        {typed && found.length === 0 && <p className="text-sm text-[var(--muted)]">{t("Také mesto v zozname nemáme. Skúste najbližšie väčšie.")}</p>}
      </div>
      <button
        type="button"
        onClick={() => {
          setAsked(true);
          if (fix) {
            const town = closestTown(towns, fix);
            if (town) router.push(langPath(lang, `/vylety-z/${town.id}`));
          } else locate();
        }}
        disabled={asked && status === "locating"}
        className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent-soft)] px-4 text-base font-bold text-[var(--accent)] disabled:opacity-70"
      >
        <UiIcon name="pin" size={18} />
        {asked && status === "locating" ? t("Hľadáme vašu polohu…") : t("Najbližšie mesto podľa polohy")}
      </button>
      {asked && message && status !== "locating" && <p className="text-sm text-[var(--muted)]">{t(message)}</p>}
    </div>
  );
}
