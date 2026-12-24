"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { UiIcon } from "@/components/UiIcon";
import { useT } from "@/lib/i18n";

/**
 * A sideways row (photos, place cards) with round arrow buttons at its ends on a computer, where a mouse can't swipe
 * it (Peter, 23 Dec 2026). The row is the first element inside; an arrow shows only while there is more that way.
 * Phones swipe and get no buttons.
 */
export function ScrollRow({ children }: { children: ReactNode }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ left: false, right: false });
  const row = () => box.current?.firstElementChild as HTMLElement | null | undefined;
  useEffect(() => {
    const el = row();
    if (!el) return;
    const check = () => setEnds({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  const go = (dir: 1 | -1) => {
    const el = row();
    if (!el) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.8), behavior: smooth ? "smooth" : "instant" });
  };
  const arrow = (dir: 1 | -1, on: boolean) => (
    <button
      type="button"
      aria-label={dir < 0 ? t("Posunúť doľava") : t("Posunúť doprava")}
      onClick={() => go(dir)}
      tabIndex={on ? 0 : -1}
      className={`absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--card-edge)] bg-[var(--card-bg)] shadow-[var(--shadow-float)] transition-opacity duration-150 lg:flex ${
        dir < 0 ? "-left-3" : "-right-3"
      } ${on ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <UiIcon name="chev" size={18} className={dir < 0 ? "rotate-180" : ""} />
    </button>
  );
  return (
    <div ref={box} className="relative">
      {children}
      {arrow(-1, ends.left)}
      {arrow(1, ends.right)}
    </div>
  );
}
