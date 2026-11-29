"use client";

import { useEffect } from "react";
import type { RefObject } from "react";

/**
 * Focus handling for the windows that cover the page (C98 rest, C113): the start sheet, the menu, the full-screen
 * maps and the small windows. While one is open the Tab key stays inside it, and when it closes the focus goes back
 * to the button that opened it, so a keyboard or screen-reader user is never dropped at the top of the page.
 *
 * On opening, a window that has no focus inside yet gets it on its own panel (tabIndex -1), never on a field: a
 * focused search field would raise the phone keyboard (StartSheet asks for that itself with `focusSearch`).
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** The element an invisible stand-in field took the focus from (StartSheet's iPhone keyboard trick). */
let standInOpener: HTMLElement | null = null;

/** Call before a stand-in takes the focus, so the window that opens next can give it back to the real button. */
export function noteOpener() {
  const el = document.activeElement;
  standInOpener = el instanceof HTMLElement && el !== document.body ? el : null;
}

/** The focusable things inside `box` that can be reached with Tab (visible ones only). */
export function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[inert]") && el.getClientRects().length > 0);
}

/** Keeps the Tab key inside `ref` while `active`, and gives the focus back to the opener when it ends. */
export function useModalFocus(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const box = ref.current;
    if (!box) return;
    const was = document.activeElement;
    let opener: HTMLElement | null = was instanceof HTMLElement && was !== document.body ? was : null;
    // The stand-in field is removed as soon as the sheet has the focus (and the sheet may already have moved it to its
    // search field): the real button noted before it is the way back.
    const standIn = !!opener && opener.getAttribute("aria-hidden") === "true" && opener.tabIndex === -1;
    if (!opener || standIn || box.contains(opener)) opener = standInOpener && !box.contains(standInOpener) ? standInOpener : null;
    standInOpener = null;

    if (!box.contains(document.activeElement)) {
      if (!box.hasAttribute("tabindex")) box.setAttribute("tabindex", "-1");
      box.focus({ preventScroll: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const list = focusables(box);
      if (list.length === 0) {
        e.preventDefault();
        box.focus({ preventScroll: true });
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const at = document.activeElement;
      const inside = at instanceof Node && box.contains(at);
      if (e.shiftKey && (at === first || at === box || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      // Back to the opener only when the focus was in the window (or fell to the page with it): a tap that moved
      // the focus somewhere else on purpose (a link in the menu) keeps it there.
      const now = document.activeElement;
      const lost = !now || now === document.body || box.contains(now) || !now.isConnected;
      if (opener && opener.isConnected && lost) opener.focus({ preventScroll: true });
    };
  }, [ref, active]);
}
