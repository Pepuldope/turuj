import type { PlaceGuide } from "@/content/miesta/types";

/**
 * Every place guide, by place slug. Add a guide: write `content/miesta/{slug}.ts` exporting a PlaceGuide, import it
 * here, and run `npm test` (the content check). Slovak pages only; English pages keep the generated text.
 */
export const GUIDES: Record<string, PlaceGuide> = {};

export function guideFor(place: string): PlaceGuide | null {
  return GUIDES[place] ?? null;
}
