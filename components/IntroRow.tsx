"use client";

import { openPlanPage } from "@/components/PlanStartButton";
import { useState } from "react";
import { usePlanSteps } from "@/components/PlanStep";
import { UiIcon } from "@/components/UiIcon";
import { useT } from "@/lib/i18n";
import { photoFocus } from "@/lib/photoFocus";

/**
 * "O výlete", the last row of the Váš deň card (Peter's pick H2, 1 Jan 2027, design L8vW1EyV3S2FtcvJDAjfjg page
 * "Saved trip → intro page"): a saved plan opens on Váš deň and the round back button goes to Moje výlety, so the
 * trip's intro page (photos, what the place is, the routes) was only reachable by searching the trip again.
 */
export function IntroRow({ photo }: { photo?: string | null }) {
  const t = useT();
  const api = usePlanSteps();
  // Wikimedia can refuse the photo: the mountain sign instead of a broken picture.
  const [broken, setBroken] = useState(false);
  if (!api) return null;
  return (
    <button
      type="button"
      data-intro-row
      onClick={() => openPlanPage("info")}
      className="flex w-full items-center gap-2.5 border-t border-[var(--border)] pt-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-[var(--segment-bg)] text-[var(--accent)]">
        {photo && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element -- plain img, no cookies or referrer to Wikimedia
          <img
            src={photo}
            alt=""
            aria-hidden
            loading="lazy"
            decoding="async"
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="h-full w-full object-cover"
            style={{ objectPosition: photoFocus(photo) }}
          />
        ) : (
          <UiIcon name="peak" size={20} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14.5px] leading-tight font-bold">
          {t("O výlete")}
        </span>
        <span className="flex flex-wrap gap-x-2.5 text-[12px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1">
            <UiIcon name="camera" size={13} />
            {t("Fotky")}
          </span>
          <span className="inline-flex items-center gap-1">
            <UiIcon name="book" size={13} />
            {t("O mieste")}
          </span>
          <span className="inline-flex items-center gap-1">
            <UiIcon name="map" size={13} />
            {t("Trasy")}
          </span>
        </span>
      </span>
      <UiIcon name="chev" size={16} className="shrink-0 text-[var(--muted)]" />
    </button>
  );
}
