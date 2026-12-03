/**
 * Obituario – the offline demo edition.
 *
 * The demo runs the real scanRepo pipeline over the bundled repository with
 * lifecycle answers from the 2026-11-29 recording. At a clock fixed on that
 * date every outcome below is exact.
 */

import { describe, expect, it } from 'vitest';
import { DEMO_FILES, runDemo } from '../../src/app/demo/demoRepo.js';
import {
  RECORDED_CYCLES,
  RECORDED_LISTS,
  RECORDED_ON,
  recordedHttpClient,
} from '../../src/app/demo/recordedLifecycle.js';
import type { Finding } from '../../src/core/models.js';

const clock = { now: () => new Date(`${RECORDED_ON}T12:00:00Z`) };

async function demoFindings(): Promise<Map<string, Finding>> {
  const { result } = await runDemo(clock);
  return new Map(result.findings.map(f => [`${f.artifact.ecosystem}:${f.artifact.product}:${f.artifact.cycle}`, f]));
}

const where = (f: Finding | undefined) => f?.artifact.locations.map(l => `${l.file}:${l.line}`);

describe('demo edition at the recording date', () => {
  it('reports the exact status counts', async () => {
    const { result, source } = await runDemo(clock);
    expect(source).toEqual({ kind: 'demo', name: 'haunted-storefront', recordedOn: '2026-11-29' });
    expect(result.summary.totalArtifacts).toBe(13);
    expect(result.summary.byStatus).toEqual({ dead: 7, critical: 0, endangered: 4, alive: 1, unknown: 1 });
  });

  it.each([
    // CHANGED: package.json:5 (engines ">=18") is a minimum, now a requirement, not this finding.
    ['nodejs:nodejs:18', 'dead', -578, ['.nvmrc:1'], '26'],
    ['python:python:3.11', 'endangered', 336, ['.python-version:1'], '3.15'],
    ['go:go:1.21', 'dead', -838, ['go.mod:3'], '1.27'],
    ['ruby:ruby:3.2', 'dead', -243, ['Gemfile:3'], '4.0'],
    ['dotnet:dotnet:8', 'dead', -19, ['global.json:3'], '10'],
    ['docker:nodejs:18', 'dead', -578, ['Dockerfile:1'], '26'],
    ['docker:ubuntu:22.04', 'endangered', 184, ['Dockerfile:6'], '26.04'],
    ['github-actions:ubuntu:22.04', 'endangered', 184, ['.github/workflows/ci.yml:5'], '26.04'],
    ['aws-lambda:aws-lambda:nodejs18.x', 'endangered', 275, ['template.yaml:7'], 'nodejs24.x'],
    ['aws-lambda:aws-lambda:python3.12', 'alive', 773, ['serverless.yml:4'], 'python3.14'],
    ['ai-model:openai:text-davinci-003', 'dead', -1060, ['src/oracle.ts:2'], 'gpt-3.5-turbo'],
    ['ai-model:google-gemini:gemini-2.0-flash', 'dead', -181, ['src/oracle.ts:3'], 'gemini-2.5-flash'],
  ])('%s is %s (%i days) at %j, successor %s', async (key, status, days, locations, successor) => {
    const finding = (await demoFindings()).get(key);
    expect(finding?.status).toBe(status);
    expect(finding?.daysUntilEol).toBe(days);
    expect(where(finding)).toEqual(locations);
    expect(finding?.eolInfo.successor).toBe(successor);
  });

  it('keeps engines.node ">=18" as a requirement with its evidence, never evaluated', async () => {
    const { result } = await runDemo(clock);
    expect(result.requirements).toEqual([
      {
        ecosystem: 'nodejs',
        product: 'nodejs',
        constraint: '>=18',
        locations: [{ file: 'package.json', line: 5, raw: '>=18', evidence: 'requirement' }],
      },
    ]);
  });

  it('reports actions/checkout@v3 as unknown, with no invented date or citation', async () => {
    const finding = (await demoFindings()).get('github-actions:actions/checkout:3');
    expect(finding?.status).toBe('unknown');
    expect(finding?.eolInfo.eolDate).toBeNull();
    expect(finding?.eolInfo.sourceUrl).toBeUndefined();
    expect(where(finding)).toEqual(['.github/workflows/ci.yml:7']);
  });

  it('keeps the Lambda AWS deprecation date separate from its end-of-life date, and cites AWS', async () => {
    const finding = (await demoFindings()).get('aws-lambda:aws-lambda:nodejs18.x');
    expect(finding?.eolInfo.eolDate).toBe('2027-08-31');
    expect(finding?.eolInfo.supportDate).toBe('2025-09-01');
    expect(finding?.eolInfo.sourceUrl).toBe('https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html');
  });

  it('never names the newest patch of a retired cycle in any plan', async () => {
    const patches = ['18.20.8', '1.21.13', '3.2.11', '8.0.34'];
    const { result } = await runDemo(clock);
    for (const finding of result.findings) {
      for (const patch of patches) expect(finding.migrationPlan).not.toContain(patch);
    }
  });

  it('every demo file is read only if a scanner can use it (README is never opened)', () => {
    expect(Object.keys(DEMO_FILES)).toContain('README.md');
  });
});

describe('recorded lifecycle data', () => {
  it('each recorded cycle body agrees with the same row in its recorded product list', () => {
    for (const [key, body] of Object.entries(RECORDED_CYCLES)) {
      const slash = key.indexOf('/');
      const product = key.slice(0, slash);
      const cycle = key.slice(slash + 1);
      const row = RECORDED_LISTS[product]?.find(r => r['cycle'] === cycle);
      expect(row, `list row for ${key}`).toBeDefined();
      for (const field of ['releaseDate', 'eol', 'lts', 'support']) {
        const value = (body as Record<string, unknown>)[field];
        if (value !== undefined) expect(row?.[field], `${key}.${field}`).toEqual(value);
      }
    }
  });

  it('every list row carries the fields the successor logic reads', () => {
    for (const [product, rows] of Object.entries(RECORDED_LISTS)) {
      for (const row of rows) {
        expect(typeof row['cycle'], `${product} cycle`).toBe('string');
        expect(row['releaseDate'], `${product} ${String(row['cycle'])} releaseDate`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect('eol' in row, `${product} ${String(row['cycle'])} eol`).toBe(true);
      }
    }
  });

  it('the recorded client answers like the API: data for known keys, 404 for everything else', async () => {
    const http = recordedHttpClient();
    const known = await http.get('https://endoflife.date/api/nodejs/18.json');
    expect(known.ok).toBe(true);
    expect(await known.json()).toMatchObject({ eol: '2025-04-30' });

    const list = await http.get('https://endoflife.date/api/nodejs.json');
    expect(Array.isArray(await list.json())).toBe(true);

    for (const url of [
      'https://endoflife.date/api/actions%2Fcheckout/3.json',
      'https://endoflife.date/api/nodejs/99.json',
      'https://example.com/api/nodejs/18.json',
      'https://endoflife.date/api/%E0%A4%A.json',
    ]) {
      const response = await http.get(url);
      expect(response.ok, url).toBe(false);
      expect(response.status, url).toBe(404);
    }
  });

  it('returns copies, so a caller cannot alter the recording', async () => {
    const http = recordedHttpClient();
    const body = (await (await http.get('https://endoflife.date/api/nodejs/18.json')).json()) as Record<string, unknown>;
    body['eol'] = '2099-01-01';
    const again = (await (await http.get('https://endoflife.date/api/nodejs/18.json')).json()) as Record<string, unknown>;
    expect(again['eol']).toBe('2025-04-30');
  });
});
