/**
 * Obituario – migration target selection.
 *
 * The list fixtures are excerpts of real endoflife.date responses recorded on
 * 2026-11-29 (see src/app/demo/recordedLifecycle.ts for the full recording).
 * The fetcher test proves the cycle list is requested and used end to end.
 */

import { describe, expect, it } from 'vitest';
import { pickSuccessor } from '../../src/core/successor.js';
import { createEolFetcher } from '../../src/core/eolFetcher.js';
import { generateMigrationPlan } from '../../src/core/migrationPlan.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import { RECORDED_LISTS, RECORDED_ON } from '../../src/app/demo/recordedLifecycle.js';
import type { Clock, HttpClient } from '../../src/core/ports.js';

const TODAY = RECORDED_ON; // 2026-11-29
const list = (product: string): unknown => RECORDED_LISTS[product];

describe('pickSuccessor against recorded endoflife.date lists', () => {
  it.each([
    // [product, declared cycle, expected successor, why]
    ['nodejs', '18', '26', 'newest release that is already LTS on 2026-11-29'],
    ['python', '3.11', '3.15', 'no LTS concept: newest supported cycle'],
    ['go', '1.21', '1.27', 'eol:false counts as supported'],
    ['ruby', '3.2', '4.0', 'newest supported cycle'],
    ['dotnet', '8', '10', 'LTS 10 preferred over newer non-LTS 11'],
    ['ubuntu', '22.04', '26.04', 'LTS 26.04 preferred over newer interim 26.10'],
    ['aws-lambda', 'nodejs18.x', 'nodejs24.x', 'same family; nodejs20.x is past its AWS deprecation date'],
    ['aws-lambda', 'python3.12', 'python3.14', 'same family, newest supported'],
  ])('%s %s → %s (%s)', (product, cycle, expected) => {
    expect(pickSuccessor(list(product), product, cycle, TODAY)).toBe(expected);
  });

  it('never returns the declared cycle or anything released before it', () => {
    for (const [product, cycle] of [['nodejs', '18'], ['python', '3.11'], ['go', '1.21'], ['ubuntu', '22.04']] as const) {
      const successor = pickSuccessor(list(product), product, cycle, TODAY);
      expect(successor).not.toBe(cycle);
      const rows = list(product) as Array<{ cycle: string; releaseDate: string }>;
      const declared = rows.find(r => r.cycle === cycle);
      const chosen = rows.find(r => r.cycle === successor);
      expect((chosen?.releaseDate ?? '') > (declared?.releaseDate ?? '')).toBe(true);
    }
  });

  it('keeps AWS Lambda migrations in the same language family', () => {
    const successor = pickSuccessor(list('aws-lambda'), 'aws-lambda', 'nodejs18.x', TODAY);
    expect(successor?.startsWith('nodejs')).toBe(true);
  });

  it('does not recommend a cycle that is not yet released or already past end of life', () => {
    const rows = [
      { cycle: '1', releaseDate: '2020-01-01', eol: '2021-01-01' },
      { cycle: '2', releaseDate: '2021-01-01', eol: '2026-01-01' },
      { cycle: '3', releaseDate: '2027-01-01', eol: '2030-01-01' },
    ];
    expect(pickSuccessor(rows, 'x', '1', TODAY)).toBeNull();
  });

  it('returns null when the declared cycle is the newest supported one', () => {
    expect(pickSuccessor(list('aws-lambda'), 'aws-lambda', 'nodejs24.x', TODAY)).toBeNull();
  });

  it('returns null for anything that is not a list', () => {
    expect(pickSuccessor(null, 'nodejs', '18', TODAY)).toBeNull();
    expect(pickSuccessor({ cycle: '20' }, 'nodejs', '18', TODAY)).toBeNull();
    expect(pickSuccessor([{ nope: 1 }, 'x', 3], 'nodejs', '18', TODAY)).toBeNull();
  });

  it('ignores rows with malformed dates instead of trusting them', () => {
    const rows = [
      { cycle: '18', releaseDate: '2022-04-19', eol: '2025-04-30' },
      { cycle: '30', releaseDate: 'soon', eol: 'never' },
    ];
    expect(pickSuccessor(rows, 'nodejs', '18', TODAY)).toBeNull();
  });
});

describe('successor through the fetcher and orchestrator', () => {
  const clock: Clock = { now: () => new Date(`${TODAY}T12:00:00Z`) };

  function http(): { client: HttpClient; urls: string[] } {
    const urls: string[] = [];
    const client: HttpClient = {
      get: async (url: string) => {
        urls.push(url);
        if (url.endsWith('/api/nodejs/18.json')) {
          return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30', latest: '18.20.8' }) };
        }
        if (url.endsWith('/api/nodejs.json')) {
          return { ok: true, status: 200, json: async () => list('nodejs') };
        }
        return { ok: false, status: 404, json: async () => null };
      },
    };
    return { client, urls };
  }

  it('sets successor from the product list and keeps latestRelease informational', async () => {
    const { client } = http();
    const info = await createEolFetcher(client, clock)('nodejs', '18');
    expect(info?.latestRelease).toBe('18.20.8');
    expect(info?.successor).toBe('26');
  });

  it('requests each product list once, however many cycles are looked up', async () => {
    const { client, urls } = http();
    const fetch = createEolFetcher(client, clock);
    await fetch('nodejs', '18');
    await fetch('nodejs', '16');
    expect(urls.filter(u => u.endsWith('/api/nodejs.json'))).toHaveLength(1);
  });

  it('does not request the list without a clock or for an unknown cycle', async () => {
    const { client, urls } = http();
    await createEolFetcher(client)('nodejs', '18');
    await createEolFetcher(client, clock)('nodejs', '99');
    expect(urls.some(u => u.endsWith('/api/nodejs.json'))).toBe(false);
  });

  it('survives a failing list request and simply omits the successor', async () => {
    const client: HttpClient = {
      get: async (url: string) => {
        if (url.endsWith('/api/nodejs.json')) throw new Error('network');
        return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) };
      },
    };
    const info = await createEolFetcher(client, clock)('nodejs', '18');
    expect(info?.eolDate).toBe('2025-04-30');
    expect(info?.successor).toBeUndefined();
  });

  it('the scanned migration plan names the successor, never 18.20.8', async () => {
    const enc = new TextEncoder();
    const bytes = enc.encode('18.20.0\n');
    const result = await scanRepo({
      fileReader: { list: async () => [{ path: '.nvmrc', size: bytes.length, read: async () => bytes }] },
      httpClient: http().client,
      clock,
    });
    const plan = result.findings[0]?.migrationPlan ?? '';
    expect(plan).toContain('**nodejs 26**');
    expect(plan).not.toContain('18.20.8');
  });

  it('uses the calendar replacement model as the successor for AI models', async () => {
    const enc = new TextEncoder();
    const bytes = enc.encode('const m = "text-davinci-003";\n');
    const result = await scanRepo({
      fileReader: { list: async () => [{ path: 'src/m.ts', size: bytes.length, read: async () => bytes }] },
      httpClient: http().client,
      clock,
    });
    const finding = result.findings.find(f => f.artifact.cycle === 'text-davinci-003');
    expect(finding?.eolInfo.successor).toBe('gpt-3.5-turbo');
    expect(finding?.migrationPlan).toContain('**gpt-3.5-turbo**');
  });

  it('a plan without a successor still never names a version it was not given', () => {
    const plan = generateMigrationPlan({ product: 'go', cycle: '1.21', status: 'dead', eolInfo: { eolDate: '2024-08-13', latestRelease: '1.21.13' } });
    expect(plan).not.toContain('1.21.13');
  });
});
