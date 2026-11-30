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
  ];

  it.each(text)('text --%s on --%s is at least 4.5:1', (fg, bg) => {
    expect(contrast(colour(fg), colour(bg))).toBeGreaterThanOrEqual(4.5);
  });

  const nonText: Array<[string, string]> = [
    ['focus', 'paper'],
    ['focus', 'field'],
    ['candle', 'night'],
    ['ink', 'paper'],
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

  it('honours reduced motion: the only animation is inside prefers-reduced-motion: no-preference', () => {
    const animations = [...css.matchAll(/animation\s*:/g)].length;
    const guarded = /@media \(prefers-reduced-motion: no-preference\) {[\s\S]*?animation\s*:/.test(css);
    expect(animations).toBe(1);
    expect(guarded).toBe(true);
  });
});
