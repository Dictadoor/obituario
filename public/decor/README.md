# Decorative illustrations

Every illustration on the haunted press is a file in this folder. The four WebPs are the release artwork. The SVGs are placeholders still waiting for final art.

| File | Where it appears | Shape |
| --- | --- | --- |
| `cobweb-left.webp` | Top-left corner of the press | 320 × 320, transparent, web anchored at the top-left |
| `cobweb-right.webp` | Top-right corner of the press | 320 × 320, transparent, web anchored at the top-right |
| `candle.webp` | Top of the type case, beside the controls | 240 × 360, transparent, flame near the top |
| `engraving.webp` | Head of the printed sheet | 780 × 260, transparent, a wide strip |
| `cat-print.svg` | Framed print next to the candle (placeholder) | Portrait card, about 120 × 150 |
| `flourish.svg` | Both sides of the OBITUARIO nameplate (placeholder) | About 160 × 60, pointing left; the right one is mirrored |
| `pumpkin.svg` | Bottom-right corner of the press (placeholder) | About 160 × 140 |
| `paper-grain.svg` | Tiled over the paper and the iron (placeholder) | A tileable texture |

To swap one, replace the file and keep its name. To use another name or format (PNG, WebP, JPEG or SVG), add your file here and change its slot in `src/app/decor/assets.ts`. You don't need to change any other code.

All of these are decorative. They are shown with `alt=""` and hidden from screen readers, so replacing or removing one never changes what the page says. If a file is missing, its slot is hidden. Text never sits on a single image: the paper and iron keep solid colours underneath, so text contrast does not depend on your artwork.
