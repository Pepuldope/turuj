/**
 * Which layout a screen gets (Peter, 27 Dec 2026): an iPad held upright is a big phone, an iPad on its side is a
 * computer. So the computer layout needs 1024 px AND either a sideways screen or a mouse/trackpad; a touch screen
 * held upright stays on the phone layout however wide it is (iPad Pro 13 upright is 1032 px).
 * The same two queries are Tailwind's `lg:` / `max-lg:` (app/globals.css @custom-variant) and every plain
 * @media rule there: change them together.
 */
export const WIDE_QUERY = "(min-width: 1024px) and (orientation: landscape), (min-width: 1024px) and (pointer: fine)";
/** Exactly the screens WIDE_QUERY leaves out. */
export const NARROW_QUERY = "(max-width: 1023.98px), (orientation: portrait) and (pointer: coarse), (orientation: portrait) and (pointer: none)";
/** A tablet-wide screen (upright iPad included): the phone layout runs full width there, so photos need the bigger size. */
export const TABLET_QUERY = "(min-width: 700px)";
