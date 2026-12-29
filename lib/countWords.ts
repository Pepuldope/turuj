// The Slovak word after a number changes with the number (Peter 28 Dec 2026: "1 uložené výlety" read wrong):
// 1 uložený výlet, 2-4 uložené výlety, 0 and 5 or more uložených výletov. Each form is its own t() key, so English
// gets its own singular and plural lines in lib/en.ts.
import { pluralClass } from "@/lib/closedToday";

type T = (sk: string, vars?: Record<string, string | number>) => string;

/** The key of the right Slovak form for n: one (1), few (2-4) or many (0, 5 and more). */
export function skForm<K extends string>(n: number, one: K, few: K, many: K): K {
  const c = pluralClass(n);
  return c === "one" ? one : c === "few" ? few : many;
}

/** The small word under the saved-trips count on Nastavenia. */
export function savedTripsWord(n: number, t: T): string {
  return t(skForm(n, "uložený výlet", "uložené výlety", "uložených výletov"));
}

/** The small word under the offline-maps count on Nastavenia. */
export function offlineMapsWord(n: number, t: T): string {
  return t(skForm(n, "mapa offline", "mapy offline", "máp offline"));
}

/** "{n} of {all} saved trips": the genitive after "z" is singular only for one trip. */
export function offlineOfAll(n: number, all: number, t: T): string {
  return all === 1 ? t("{n} z 1 uloženého výletu v tomto zariadení", { n }) : t("{n} z {all} uložených výletov v tomto zariadení", { n, all });
}

/** A car park's spaces: 1 miesto, 2-4 miesta, 5 and more miest. */
export function spacesWord(n: number, t: T): string {
  return t(skForm(n, "{n} miesto", "{n} miesta", "{n} miest"), { n });
}
