"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "@/lib/dialogFocus";
import { useT } from "@/lib/i18n";
import type { UiIconName } from "@/lib/uiIcons";
import { useLeave } from "@/lib/usePresence";
import { useScrollLock } from "@/lib/useScrollLock";
import { UiIcon } from "@/components/UiIcon";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";

/** The round grey "⋯" button and the blue / grey pills of the cards in Moje výlety (Peter 30 Dec 2026, option A). */
export const PILL = `inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-bold whitespace-nowrap md:min-h-11 ${focus}`;
export const PILL_MAIN = `${PILL} bg-[var(--accent)] text-[var(--accent-contrast)]`;
/** "Začať výlet": the logo's green, set apart from the blue main buttons (Peter 1 Jan 2027). */
export const PILL_GO = `${PILL} bg-[var(--go)] text-[var(--go-contrast)]`;
export const PILL_SOFT = `${PILL} bg-[var(--segment-bg)] text-[var(--foreground)] hover:brightness-95`;
export const ROUND = `grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--segment-bg)] text-[var(--foreground)] hover:brightness-95 md:h-11 md:w-11 ${focus}`;

export type MenuItem = {
  label: string;
  icon: UiIconName;
  onPick: () => void;
  /** Red, and asked once more inside the window before it runs (no browser dialog). */
  danger?: { question: string; yes: string };
};

/**
 * "⋯" on a card in Moje výlety: the rarer actions of one plan or walk (another day, cancel, delete) in a small
 * window, so the card itself keeps one blue button (Peter 30 Dec 2026, design option A). A risky action asks first.
 */
export function MoreButton({ title, items, label }: { title: string; items: MenuItem[]; label?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={label ?? t("Ďalšie možnosti")} aria-haspopup="dialog" onClick={() => setOpen(true)} className={ROUND}>
        <UiIcon name="more" size={20} />
      </button>
      {open && createPortal(<ActionMenu title={title} items={items} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function ActionMenu({ title, items, onClose }: { title: string; items: MenuItem[]; onClose: () => void }) {
  const t = useT();
  const { state: motion, leave } = useLeave();
  const [asking, setAsking] = useState<MenuItem | null>(null);
  const close = () => leave(onClose);
  useScrollLock();
  const dlg = useRef<HTMLDivElement>(null);
  useModalFocus(dlg);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave(onClose);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, onClose]);

  const pick = (item: MenuItem) => {
    if (item.danger && asking !== item) return setAsking(item);
    // The window closes first: a second window (the calendar of "Iný deň") opens over the page, not over this one.
    leave(() => {
      onClose();
      item.onPick();
    });
  };

  return (
    <div ref={dlg} role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 grid place-items-center p-4 outline-none">
      <div data-state={motion} className="pres pres-backdrop absolute inset-0 touch-none bg-black/45" onClick={close} />
      <div data-state={motion} className="pres pres-pop relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[400px] flex-col gap-2 overflow-y-auto overscroll-contain rounded-[20px] bg-[var(--card-bg)] p-4 shadow-[var(--shadow-float)]">
        <h2 className="font-display px-1 pb-1 text-[19px] leading-tight font-extrabold break-words">{title}</h2>
        {asking ? (
          <>
            <p className="px-1 pb-2 text-[15px]">{asking.danger!.question}</p>
            <button type="button" onClick={() => pick(asking)} className={`${PILL} bg-[var(--danger)] text-[var(--card-bg)]`}>
              {asking.danger!.yes}
            </button>
            <button type="button" onClick={() => setAsking(null)} className={PILL_SOFT}>
              {t("Nie, nechať")}
            </button>
          </>
        ) : (
          <>
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => pick(item)}
                className={`flex min-h-[52px] items-center gap-3 rounded-[14px] px-3 text-left text-[15.5px] font-bold ${
                  item.danger ? "bg-[color-mix(in_srgb,var(--danger)_10%,var(--card-bg))] text-[var(--danger)]" : "bg-[var(--background)] hover:bg-[var(--segment-bg)]"
                } ${focus}`}
              >
                <UiIcon name={item.icon} size={20} />
                <span>{item.label}</span>
              </button>
            ))}
            <button type="button" onClick={close} className={`${PILL} mt-1 text-[var(--muted)]`}>
              {t("Zavrieť")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
