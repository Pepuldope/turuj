import type { PlaceGuide } from "@/content/miesta/types";
import { devinskaKobyla } from "./devinska-kobyla";
import { oravskyHrad } from "./oravsky-hrad";
import { plesnivec } from "./plesnivec";
import { velkyRozsutec } from "./velky-rozsutec";

/**
 * Every place guide, by place slug. Add a guide: write `content/miesta/{slug}.ts` exporting a PlaceGuide, import it
 * here, and run `npm test` (the content check). Slovak pages only; English pages keep the generated text.
 */
export const GUIDES: Record<string, PlaceGuide> = {
  "devinska-kobyla": devinskaKobyla,
  "oravsky-hrad": oravskyHrad,
  plesnivec,
  "velky-rozsutec": velkyRozsutec,
};

export function guideFor(place: string): PlaceGuide | null {
  return GUIDES[place] ?? null;
}
