"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";
import { UiIcon } from "@/components/UiIcon";
import { haversineM } from "@/lib/geo";
import { useT } from "@/lib/i18n";
import { useUserLocation } from "@/lib/userLocation";

interface PickTown {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

function nearest(towns: PickTown[], p: { lat: number; lon: number }): PickTown {
  return towns.reduce((best, t) => (haversineM(t, p) < haversineM(best, p) ? t : best), towns[0]);
}

/**
 * The spring-holidays page's town: the one nearest the visitor's start (typed or GPS) once it is known, else the
 * first; a dropdown and "Podľa polohy" change it. Every town's trips are in the page already, only one is shown.
 */
export function SpringTownPicker({ towns, panels }: { towns: PickTown[]; panels: Record<string, ReactNode> }) {
  const t = useT();
  const selectId = useId();
  const { ready, start, fix, status, message, locate } = useUserLocation();
  // A town picked in the dropdown wins, until "Podľa polohy" asks for the visitor's own start again.
  const [chosen, setChosen] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  // "Podľa polohy" means the GPS fix, even when a typed start (usually home) is saved.
  const here = asked && fix ? fix : ready ? start : null;
  const auto = here ? nearest(towns, here).id : null;
  const town = chosen && !asked ? chosen : (auto ?? chosen ?? towns[0].id);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <label htmlFor={selectId} className="font-semibold">
          {t("Výlety z")}
        </label>
        <select
          id={selectId}
          value={town}
          onChange={(e) => {
            setChosen(e.target.value);
            setAsked(false);
          }}
          className="h-11 rounded-full border border-[var(--card-edge)] bg-[var(--card-bg)] px-4 font-bold text-[var(--foreground)]"
        >
          {towns.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setAsked(true);
            locate();
          }}
          disabled={asked && status === "locating"}
          className="flex h-11 items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-4 font-semibold text-[var(--accent)] disabled:opacity-70"
        >
          <UiIcon name="pin" size={17} />
          {asked && status === "locating" ? t("Hľadáme vašu polohu…") : t("Podľa polohy")}
        </button>
      </div>
      {asked && message && status !== "locating" && <p className="-mt-2 text-sm text-[var(--muted)]">{t(message)}</p>}
      {towns.map((x) => (
        <div key={x.id} hidden={x.id !== town}>
          {panels[x.id]}
        </div>
      ))}
    </div>
  );
}
