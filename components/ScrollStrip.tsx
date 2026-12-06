"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { UiIcon } from "@/components/UiIcon";

/** The soft fade at an edge, px. */
const FADE = 24;

/** Smooth scrolling unless the visitor asked for less motion. */
export function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/**
 * A strip that scrolls sideways (a swipe, a trackpad, the keyboard when focused): no scrollbar, and a soft fade at an
 * edge only when there is more content that way. `startAt` gives the scroll position to open at: applied once per `startKey`,
 * as soon as the strip really has a width (a step that opens later, a card that mounts closed, has none at first), never
 * while the visitor is scrolling or holds a finger on it (a new `startKey` then waits: 25 Nov 2026, C221). The caller owns the scroller's ref (for scrolling it itself).
 */
export function ScrollStrip({
  scrollerRef,
  className = "",
  startAt,
  startKey = "",
  arrows,
  children,
}: {
  scrollerRef: RefObject<HTMLDivElement | null>;
  className?: string;
  startAt?: (el: HTMLDivElement) => number;
  /** Open at `startAt` again when this changes (the day, for the trip track). */
  startKey?: string;
  /**
   * ‹ › buttons at the ends, on a computer with a mouse only (a mouse wheel can't scroll sideways, so the days
   * beyond the edge were out of reach: Peter's testers, 29 Nov 2026). The two are the buttons' names for screen readers.
   */
  arrows?: { prev: string; next: string };
  children: ReactNode;
}) {
  const [fade, setFade] = useState({ left: false, right: false });
  const latest = useRef(startAt);
  const applied = useRef<string | null>(null);
  // A finger or the mouse is down on the strip: it is theirs, whatever changes meanwhile.
  const held = useRef(false);
  useEffect(() => {
    latest.current = startAt;
  });
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const sync = () => {
      const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
      setFade((f) => (f.left === next.left && f.right === next.right ? f : next));
    };
    // Opens at `startAt` (instant, never an animation) and keeps re-applying it while the layout settles (the track
    // gets its real width a frame or two later: applying it only once left the strip at ~1:00, 12 Nov 2026), until
    // the visitor touches the strip; then it is theirs until the key changes.
    applied.current = null;
    const open = () => {
      if (held.current || applied.current === startKey || !latest.current || el.clientWidth === 0 || el.scrollWidth <= el.clientWidth) return;
      el.scrollTo({ left: Math.max(0, Math.min(latest.current(el), el.scrollWidth - el.clientWidth)), behavior: "instant" });
    };
    const mine = () => {
      applied.current = startKey;
    };
    const hold = () => {
      held.current = true;
    };
    const letGo = () => {
      held.current = false;
    };
    open();
    const frame = requestAnimationFrame(open);
    const late = setTimeout(open, 400);
    for (const ev of ["pointerdown", "wheel", "touchstart", "keydown"] as const) el.addEventListener(ev, mine, { passive: true });
    el.addEventListener("pointerdown", hold, { passive: true });
    for (const ev of ["pointerup", "pointercancel"] as const) window.addEventListener(ev, letGo, { passive: true });
    el.addEventListener("scroll", sync, { passive: true });
    const ro = new ResizeObserver(() => {
      open();
      sync();
    });
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
      for (const ev of ["pointerdown", "wheel", "touchstart", "keydown"] as const) el.removeEventListener(ev, mine);
      el.removeEventListener("pointerdown", hold);
      for (const ev of ["pointerup", "pointercancel"] as const) window.removeEventListener(ev, letGo);
      el.removeEventListener("scroll", sync);
      ro.disconnect();
    };
  }, [scrollerRef, startKey]);
  const mask = `linear-gradient(to right, ${fade.left ? "transparent" : "black"} 0, black ${FADE}px, black calc(100% - ${FADE}px), ${fade.right ? "transparent" : "black"} 100%)`;
  const strip = (
    <div
      ref={scrollerRef}
      className={`touch-pan-x touch-pan-y overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      {children}
    </div>
  );
  if (!arrows) return strip;
  const page = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(80, el.clientWidth * 0.7), behavior: scrollBehavior() });
  };
  const arrow = (dir: -1 | 1, show: boolean) => (
    <button
      type="button"
      aria-label={dir < 0 ? arrows.prev : arrows.next}
      tabIndex={-1}
      onClick={() => page(dir)}
      // Big and filled, so they read as buttons on the strip rather than a faint hint (Peter, 29 Nov 2026).
      className={`absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] shadow-[0_2px_8px_rgba(20,35,59,0.35)] ring-2 ring-[var(--card-bg)] transition-[opacity,scale] duration-150 pointer-fine:grid hover:scale-110 motion-reduce:transition-none ${dir < 0 ? "-left-1 rotate-180" : "-right-1"} ${show ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <UiIcon name="chev" size={22} />
    </button>
  );
  return (
    <div className="relative">
      {strip}
      {arrow(-1, fade.left)}
      {arrow(1, fade.right)}
    </div>
  );
}
