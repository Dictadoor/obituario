/**
 * Obituario – i18n, formatting and the plan Markdown renderer (Node, no DOM).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  countdown,
  describeError,
  describeSource,
  findingId,
  formatDate,
  formatDateTime,
  isoDay,
  isUpcoming,
  leadFinding,
  locationHref,
} from '../../src/app/format.js';
import { DECOR_FILES, decorUrl, type DecorSlot } from '../../src/app/decor/assets.js';
import {
  detectLocale,
  LOCALE_STORAGE_KEY,
  MESSAGES,
  readStoredLocale,
  storeLocale,
} from '../../src/app/i18n.js';
import { parseBlocks, PlanMarkdown } from '../../src/app/markdown.js';
import { ArchiveError, type ArchiveErrorCode } from '../../src/core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../../src/core/githubUrl.js';
import { generateMigrationPlan } from '../../src/core/migrationPlan.js';
import type { EolInfo, EolStatus, Finding } from '../../src/core/models.js';

const en = MESSAGES.en;
const es = MESSAGES.es;

function finding(status: EolStatus, days: number | null, eolInfo: EolInfo = { eolDate: null }): Finding {
  return {
    artifact: { ecosystem: 'nodejs', product: 'nodejs', cycle: '18', locations: [{ file: 'a/b c.ts', line: 7, raw: '' }] },
    eolInfo,
    status,
    daysUntilEol: days,
    migrationPlan: '',
  };
}

describe('detectLocale and stored choice', () => {
  it.each([
    [['es-MX', 'en'], 'es'],
    [['ES'], 'es'],
    [['fr-FR', 'es-ES'], 'es'],
    [['en-GB', 'es'], 'en'],
    [['de', 'fr'], 'en'],
    [[], 'en'],
  ])('%j → %s', (languages, expected) => {
    expect(detectLocale(languages)).toBe(expected);
  });

  it('falls back to English with no language list', () => {
    expect(detectLocale(undefined)).toBe('en');
  });

  it('reads and writes the stored locale, ignoring junk and storage errors', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readStoredLocale(storage)).toBeNull();
    storeLocale(storage, 'es');
    expect(store.get(LOCALE_STORAGE_KEY)).toBe('es');
    expect(readStoredLocale(storage)).toBe('es');
    store.set(LOCALE_STORAGE_KEY, 'klingon');
    expect(readStoredLocale(storage)).toBeNull();

    const broken = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(readStoredLocale(broken)).toBeNull();
    expect(() => storeLocale(broken, 'en')).not.toThrow();
    expect(readStoredLocale(undefined)).toBeNull();
  });
});

describe('message catalogues', () => {
  /** Collects every string leaf and every function's sample output. */
  function leaves(value: unknown, path = ''): Array<[string, string]> {
    if (typeof value === 'string') return [[path, value]];
    if (typeof value === 'function') return [[path, String((value as (...a: unknown[]) => unknown)(3, 'x', 2))]];
    if (typeof value === 'object' && value !== null) {
      return Object.entries(value).flatMap(([k, v]) => leaves(v, path === '' ? k : `${path}.${k}`));
    }
    return [];
  }

  it('Spanish has exactly the same keys as English', () => {
    expect(leaves(es).map(([k]) => k)).toEqual(leaves(en).map(([k]) => k));
  });

  it('every message is non-empty, and Spanish is actually translated', () => {
    const shared = new Set(['title', 'languageNames.en', 'languageNames.es', 'ecosystem.github-actions']);
    const english = new Map(leaves(en));
    for (const [key, text] of leaves(es)) {
      expect(text.trim().length, key).toBeGreaterThan(0);
      if (!shared.has(key)) expect(text, key).not.toBe(english.get(key));
    }
  });

  it('pluralises in both languages', () => {
    expect(en.countdown.diedAgo(1)).toBe('Died 1 day ago');
    expect(en.countdown.diedAgo(2)).toBe('Died 2 days ago');
    expect(es.countdown.remain(1)).toBe('Queda 1 día');
    expect(es.countdown.remain(5)).toBe('Quedan 5 días');
    expect(es.results.examined(1)).toBe('1 declaración examinada');
  });
});

describe('formatting', () => {
  it('formats ISO dates in UTC in both languages without shifting the day', () => {
    expect(formatDate('2025-04-30', 'en')).toBe('April 30, 2025');
    expect(formatDate('2025-04-30', 'es')).toBe('30 de abril de 2025');
    expect(formatDate('2025-01-01', 'en')).toBe('January 1, 2025');
  });

  it('returns anything that is not an ISO date unchanged', () => {
    expect(formatDate('soon', 'en')).toBe('soon');
    expect(formatDate('2025-13-45', 'en')).toBe('2025-13-45');
    expect(formatDateTime('not a date', 'en')).toBe('not a date');
  });

  it('isoDay uses the UTC date', () => {
    expect(isoDay(new Date('2026-11-29T23:59:59Z'))).toBe('2026-11-29');
  });

  it.each([
    ['dead', -578, {}, 'Died 578 days ago'],
    ['critical', 0, {}, 'Reaches end of life today'],
    ['endangered', 184, {}, '184 days remain'],
    ['alive', null, { noEolPlanned: true }, 'No end of life announced'],
    ['dead', null, { deadWithUnknownDate: true }, 'End of life confirmed; date not recorded'],
    ['unknown', null, {}, 'No lifecycle data found'],
    ['alive', null, {}, 'No lifecycle data found'],
  ] as const)('countdown for %s %s', (status, days, extra, text) => {
    expect(countdown(finding(status, days, { eolDate: null, ...extra }), en)).toBe(text);
  });

  it('builds a GitHub link pinned to the commit, and none for local sources', () => {
    const location = { file: 'a/b c.ts', line: 7, raw: '' };
    expect(
      locationHref({ kind: 'github', owner: 'octo', repo: 'hello', ref: 'main', commitSha: 'abc123', files: 1 }, location),
    ).toBe('https://github.com/octo/hello/blob/abc123/a/b%20c.ts#L7');
    expect(locationHref({ kind: 'zip', name: 'x.zip' }, location)).toBeNull();
    expect(locationHref({ kind: 'demo', name: 'd', recordedOn: '2026-11-29' }, location)).toBeNull();
  });

  it('makes DOM-safe, distinct notice ids', () => {
    const a = finding('dead', -1);
    const b = { ...a, artifact: { ...a.artifact, ecosystem: 'github-actions' as const, product: 'actions/checkout', cycle: '3' } };
    expect(findingId(a)).toMatch(/^notice-[A-Za-z0-9_-]+$/);
    expect(findingId(b)).toMatch(/^notice-[A-Za-z0-9_-]+$/);
    expect(findingId(a)).not.toBe(findingId(b));
  });

  it('describes every source kind', () => {
    expect(describeSource({ kind: 'github', owner: 'o', repo: 'r', ref: null, commitSha: 'abcdef1234567', files: 4 }, en, 'en')).toBe(
      'github.com/o/r at commit abcdef1, 4 files read',
    );
    expect(describeSource({ kind: 'zip', name: 'r.zip' }, es, 'es')).toBe('Archivo ZIP r.zip');
    expect(describeSource({ kind: 'folder', name: 'repo' }, en, 'en')).toBe('Folder repo');
    expect(describeSource({ kind: 'demo', name: 'd', recordedOn: '2026-11-29' }, en, 'en')).toContain('November 29, 2026');
  });
});

describe('the edition lead and countdown headlines', () => {
  const named = (status: EolStatus, days: number | null, cycle: string): Finding => {
    const f = finding(status, days);
    return { ...f, artifact: { ...f.artifact, cycle } };
  };

  it.each([
    ['critical', 40, true],
    ['endangered', 200, true],
    ['alive', 900, true],
    ['critical', 0, true],
    ['dead', -3, false],
    ['dead', null, false],
    ['unknown', null, false],
    ['alive', null, false],
  ] as const)('isUpcoming(%s, %s days) = %s', (status, days, expected) => {
    expect(isUpcoming(finding(status, days))).toBe(expected);
  });

  it('picks the soonest upcoming end of life, never an expired one', () => {
    const dead = named('dead', -500, '16');
    const soon = named('critical', 30, '18');
    const later = named('endangered', 200, '20');
    expect(leadFinding([dead, later, soon])).toBe(soon);
  });

  it('breaks ties by notice id, so the lead is stable whatever the input order', () => {
    const a = named('endangered', 100, '20');
    const b = named('endangered', 100, '22');
    expect(leadFinding([b, a])).toBe(a);
    expect(leadFinding([a, b])).toBe(a);
  });

  it('has no lead when nothing is counting down', () => {
    expect(leadFinding([named('dead', -1, '16'), named('unknown', null, 'x')])).toBeNull();
    expect(leadFinding([])).toBeNull();
  });
});

describe('decorative illustrations', () => {
  it('serves every slot from public/decor under the site base path', () => {
    // CHANGED (release art): the candle, cobwebs and engraving are now the prepared WebPs.
    expect(decorUrl('candle', '/obituario/')).toBe('/obituario/decor/candle.webp');
    expect(decorUrl('candle', '/obituario')).toBe('/obituario/decor/candle.webp');
    expect(decorUrl('engraving', '/')).toBe('/decor/engraving.webp');
    expect(decorUrl('cobwebLeft', '/')).toBe('/decor/cobweb-left.webp');
    expect(decorUrl('cobwebRight', '/')).toBe('/decor/cobweb-right.webp');
    expect(decorUrl('pumpkin', '/')).toBe('/decor/pumpkin.svg');
  });

  it('points each slot at a file that exists in public/decor', async () => {
    const { existsSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    for (const slot of Object.keys(DECOR_FILES) as DecorSlot[]) {
      const file = fileURLToPath(new URL(`../../public/decor/${DECOR_FILES[slot]}`, import.meta.url));
      expect(existsSync(file), slot).toBe(true);
    }
  });
});

describe('describeError', () => {
  it('maps every archive error code to a translated, fixed message', () => {
    const codes = Object.keys(en.errors.archive) as ArchiveErrorCode[];
    for (const code of codes) {
      const error = new ArchiveError(code, `raw ${code} https://api.github.com/x ghp_SECRET`);
      for (const [locale, m] of [['en', en], ['es', es]] as const) {
        const text = describeError(error, m, locale);
        expect(text).toBe(m.errors.archive[code]);
        expect(text).not.toContain('ghp_SECRET');
      }
    }
  });

  it('names the rate-limit reset time when GitHub gave one', () => {
    const error = new ArchiveError('rate-limited', 'raw', { resetAt: '2026-11-29T21:00:00.000Z' });
    expect(describeError(error, en, 'en')).toContain('Try again after');
    expect(describeError(error, es, 'es')).toContain('Inténtalo después de');
  });

  it('handles invalid URLs and anything unexpected without echoing it', () => {
    expect(describeError(new InvalidGitHubUrlError(), es, 'es')).toBe(es.errors.invalidUrl);
    expect(describeError(new Error('https://ghp_SECRET@github.com'), en, 'en')).toBe(en.errors.unexpected);
    expect(describeError('boom', en, 'en')).toBe(en.errors.unexpected);
  });
});

describe('plan Markdown renderer', () => {
  const html = (markdown: string) => renderToStaticMarkup(createElement(PlanMarkdown, { markdown }));

  it('renders every status plan produced by the core', () => {
    for (const status of ['dead', 'critical', 'endangered', 'alive', 'unknown'] as const) {
      const plan = generateMigrationPlan({
        product: 'aws-lambda', cycle: 'nodejs18.x', status,
        eolInfo: { eolDate: status === 'unknown' ? null : '2027-08-31', successor: 'nodejs24.x', sourceUrl: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html' },
      });
      const out = html(plan);
      expect(out).toContain('<h3>');
      expect(out).toContain('SHALL');
      expect(out).toContain('href="https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html"');
      expect(out).not.toContain('&gt; Source');
      expect(out).not.toContain('**');
    }
  });

  it('turns a trailing "> Source" line into a quote even without a blank line', () => {
    const blocks = parseBlocks('Para one\nline two\n> Source: <https://example.com>\n\n### Head');
    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'Para one line two' },
      { kind: 'quote', text: 'Source: <https://example.com>' },
      { kind: 'heading', text: 'Head' },
    ]);
  });

  it('renders code, bold and links', () => {
    const out = html('Use `nodejs 24` and **upgrade** per [docs](https://endoflife.date/nodejs).');
    expect(out).toContain('<code>nodejs 24</code>');
    expect(out).toContain('<strong>upgrade</strong>');
    expect(out).toContain('<a href="https://endoflife.date/nodejs" rel="noopener noreferrer" target="_blank">docs</a>');
  });

  it('never injects HTML and never links non-http schemes', () => {
    const out = html('<img src=x onerror=alert(1)> [click](javascript:alert(1)) <javascript:alert(1)>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
    expect(out).not.toContain('href="javascript');
  });

  it('ignores empty input', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(html('\n\n')).toBe('');
  });
});
