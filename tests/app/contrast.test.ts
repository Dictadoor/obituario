/**
 * Obituario – WCAG 2.1 AA colour contrast audit (NFR-08).
 *
 * Reads the colour custom properties from src/app/styles.css and checks every
 * text/background pair the stylesheet uses: 4.5:1 for text (SC 1.4.3) and
 * 3:1 for focus outlines and control borders (SC 1.4.11).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../../src/app/styles.css', import.meta.url)), 'utf8');
const root = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? '';
const colours = new Map<string, string>(
  [...root.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map(m => [m[1] as string, (m[2] as string).toLowerCase()]),
);

function colour(name: string): string {
  const value = colours.get(name);
  if (value === undefined) throw new Error(`--${name} is not a hex colour in :root`);
  return value;
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('contrast helper', () => {
  it('matches the WCAG reference values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});

describe('palette meets WCAG 2.1 AA', () => {
  const text: Array<[string, string]> = [
    ['ink', 'paper'],
    ['ink', 'paper-deep'],
    ['ink', 'field'],
    ['ink-muted', 'paper'],
    ['ink-muted', 'field'],
    ['link', 'paper'],
    ['paper', 'ink'],
    ['paper', 'ink-muted'],
    ['status-dead', 'paper'],
    ['status-critical', 'paper'],
    ['status-endangered', 'paper'],
    ['status-alive', 'paper'],
    ['status-unknown', 'paper'],
    ['smoke', 'night'],
    ['candle', 'night'],
    ['night', 'candle'],
    // The haunted press: text on iron, wood and the red-ink plates.
    ['cream', 'iron'],
    ['cream', 'iron-raised'],
    ['smoke', 'iron'],
    ['smoke', 'iron-raised'],
    ['cream', 'wood'],
    ['cream', 'wood-raised'],
    ['smoke', 'wood'],
    ['cream', 'plate-red'],
    ['cream', 'plate-red-deep'],
    ['ink', 'paper-deep'],
  ];

  it.each(text)('text --%s on --%s is at least 4.5:1', (fg, bg) => {
    expect(contrast(colour(fg), colour(bg))).toBeGreaterThanOrEqual(4.5);
  });

  const nonText: Array<[string, string]> = [
    ['focus', 'paper'],
    ['focus', 'field'],
    ['candle', 'night'],
    ['ink', 'paper'],
    // Focus rings on the iron frame and the wooden type case.
    ['focus-on-iron', 'iron'],
    ['focus-on-iron', 'iron-raised'],
    ['focus-on-iron', 'wood'],
    ['focus-on-iron', 'wood-raised'],
    // Input fields and plates stand out from the wood they sit on.
    ['field', 'wood'],
    ['paper', 'wood'],
    ['plate-red', 'paper'],
  ];

  it.each(nonText)('focus and borders --%s on --%s are at least 3:1', (fg, bg) => {
    expect(contrast(colour(fg), colour(bg))).toBeGreaterThanOrEqual(3);
  });

  it('declares every status colour the UI uses', () => {
    for (const status of ['dead', 'critical', 'endangered', 'alive', 'unknown']) {
      expect(colours.has(`status-${status}`), status).toBe(true);
      expect(css).toContain(`.status--${status} { color: var(--status-${status}); }`);
    }
  });

  // CHANGED (press redesign): the page now has several animations (candle,
  // roller, type being set, sheet reveal). The rule is unchanged in substance:
  // every animation, wherever it is declared, must sit inside a
  // `prefers-reduced-motion: no-preference` block, so reduced motion means none.
  it('honours reduced motion: every animation is inside prefers-reduced-motion: no-preference', () => {
    const guards: Array<[number, number]> = [];
    for (const match of css.matchAll(/@media \(prefers-reduced-motion: no-preference\)\s*{/g)) {
      const open = (match.index ?? 0) + match[0].length - 1;
      let depth = 0;
      let end = open;
      for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
      guards.push([open, end]);
    }
    const animations = [...css.matchAll(/\banimation(-name)?\s*:/g)].map(m => m.index ?? 0);
    expect(animations.length).toBeGreaterThan(0);
    const unguarded = animations.filter(at => !guards.some(([from, to]) => at > from && at < to));
    expect(unguarded, 'animation declared outside the reduced-motion guard').toEqual([]);
    // No transitions either: they would move things even with reduced motion set.
    expect(css).not.toMatch(/\btransition\s*:/);
  });

  it('keeps the sheet reveal free of opacity changes, so text contrast never dips mid-animation', () => {
    const feed = /@keyframes feed\s*{([\s\S]*?)}\s*}/.exec(css)?.[1] ?? '';
    expect(feed).toContain('clip-path');
    expect(feed).not.toContain('opacity');
  });
});
