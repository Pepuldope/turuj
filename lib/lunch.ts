/** Lunch can last from 5 minutes to 3 hours, in 5-minute steps (Peter, 22 Dec 2026). */
export const LUNCH_STEP = 5;
export const LUNCH_MAX = 180;

/** A length typed or stepped by the visitor, as whole minutes within the limits. */
export const lunchLength = (min: number) => Math.max(LUNCH_STEP, Math.min(LUNCH_MAX, Math.round(min)));

/** "12:35" as minutes after midnight. */
export const clockMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * Where on the walk (0 = start, 1 = end) the group is `elapsed` minutes after setting off, given the other
 * pauses of the day. A time that falls inside another pause means lunch comes right after that pause.
 */
export function walkPosition(elapsed: number, walkMin: number, pauses: { at: number; min: number }[]): number {
  let stood = 0;
  for (const p of [...pauses].sort((a, b) => a.at - b.at)) {
    const arrive = p.at * walkMin + stood;
    if (elapsed <= arrive) break;
    if (elapsed < arrive + p.min) return p.at;
    stood += p.min;
  }
  return Math.min(1, Math.max(0, (elapsed - stood) / Math.max(1, walkMin)));
}

/** Whether a chosen lunch time falls outside the walk (the walk may have moved since it was picked). */
export function lunchOutside(at: string | undefined, from: string, to: string): "before" | "after" | null {
  if (!at) return null;
  if (clockMin(at) < clockMin(from)) return "before";
  return clockMin(at) > clockMin(to) ? "after" : null;
}

