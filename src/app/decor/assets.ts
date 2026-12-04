/**
 * Obituario – the haunted press's decorative illustrations, in one place.
 *
 * Every illustration is a file in public/decor/. To use your own art, either
 * replace a file with one of the same name, or point its slot below at a new
 * file (PNG, WebP, JPEG or SVG) that you add to public/decor/. Nothing else in
 * the UI refers to these files, and none of them carries meaning: they are all
 * shown with alt="" and hidden from assistive technology, so swapping or
 * removing one never changes what the page says or how it works.
 */

export type DecorSlot =
  | 'cobwebLeft'
  | 'cobwebRight'
  | 'candle'
  | 'catPrint'
  | 'engraving'
  | 'flourish'
  | 'pumpkin'
  | 'paperGrain'
  // The opening curtain (components/Intro.tsx).
  | 'spider'
  | 'ghost'
  | 'mummy'
  | 'cloud'
  | 'raven'
  | 'skeleton'
  | 'bat';

/** File name in public/decor/ for each slot. */
export const DECOR_FILES: Readonly<Record<DecorSlot, string>> = {
  /** Top-left corner of the press, anchored at its top-left. */
  cobwebLeft: 'cobweb-left.webp',
  /** Top-right corner of the press, anchored at its top-right. */
  cobwebRight: 'cobweb-right.webp',
  /** Beside the controls, at the top of the type case. Flickers unless reduced motion is set. */
  candle: 'candle.webp',
  /** Small framed print propped next to the candle. */
  catPrint: 'cat-print.svg',
  /** Engraving printed at the head of the sheet. Wide and short (about 480 × 130). */
  engraving: 'engraving.webp',
  /** Ornament beside the OBITUARIO nameplate, drawn pointing left; the right one is mirrored. */
  flourish: 'flourish.svg',
  /** Bottom-right corner of the press. */
  pumpkin: 'pumpkin.svg',
  /** Tiled texture laid over the paper and the iron. */
  paperGrain: 'paper-grain.svg',
  /** Opening curtain: two spiders that drop on their threads from the top edge. */
  spider: 'spider.webp',
  /** Opening curtain: drifts up from the lower left. */
  ghost: 'ghost.webp',
  /** Opening curtain: rises from the lower right. */
  mummy: 'mummy.webp',
  /** Opening curtain: two drifting banks of fog, the front one mirrored. */
  cloud: 'cloud.webp',
  /** Opening curtain: perched on the left (hidden on narrow screens). */
  raven: 'raven.webp',
  /** Opening curtain: lower left corner. */
  skeleton: 'skeleton.webp',
  /** Opening curtain: swoops in from the upper right. */
  bat: 'bat.webp',
};

/** Public URL of a slot's file, under the site's base path (for example /obituario/ on GitHub Pages). */
export function decorUrl(slot: DecorSlot, base: string = import.meta.env.BASE_URL): string {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}decor/${DECOR_FILES[slot]}`;
}
