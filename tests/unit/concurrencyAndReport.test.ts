/**
 * Obituario – mapBounded, sortFindings and hasDeathNotices, plus the
 * orchestrator's read policy (only scan targets are opened, with a bound).
 */

import { describe, expect, it } from 'vitest';
import { mapBounded } from '../../src/core/concurrency.js';
import { hasDeathNotices, sortFindings, STATUS_ORDER } from '../../src/core/report.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { EolStatus, Finding, ScanResult } from '../../src/core/models.js';
import type { FileEntry, HttpClient } from '../../src/core/ports.js';

describe('mapBounded', () => {
  it('keeps input order and respects the limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapBounded([5, 1, 4, 2, 3], 2, async n => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, n));
      inFlight -= 1;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });

  it('returns an empty array for no items', async () => {
    expect(await mapBounded([], 4, async () => 1)).toEqual([]);
  });

  it('runs at least one worker for a limit below 1', async () => {
    expect(await mapBounded([1, 2], 0, async n => n)).toEqual([1, 2]);
  });

  it('rethrows the first failure, even a falsy thrown value, and stops scheduling', async () => {
    const seen: number[] = [];
    const attempt = mapBounded([1, 2, 3, 4, 5, 6], 1, async n => {
      seen.push(n);
      if (n === 2) throw null; // eslint-disable-line no-throw-literal
      return n;
    });
    await expect(attempt).rejects.toBeNull();
    expect(seen).toEqual([1, 2]);
  });
});

function finding(status: EolStatus, days: number | null, product = 'p', cycle = '1'): Finding {
  return {
    artifact: { ecosystem: 'nodejs', product, cycle, locations: [{ file: 'f', line: 1, raw: '' }] },
    eolInfo: { eolDate: null },
    status,
    daysUntilEol: days,
    migrationPlan: '',
  };
}

describe('sortFindings', () => {
  it('orders by status, then by days, then by name', () => {
    const input = [
      finding('alive', 900, 'z'),
      finding('unknown', null, 'u'),
      finding('dead', -19, 'b'),
      finding('endangered', 200, 'e'),
      finding('dead', -578, 'a'),
      finding('critical', 10, 'c'),
      finding('dead', null, 'd'),
    ];
    const sorted = sortFindings(input).map(f => `${f.status}:${f.artifact.product}`);
    expect(sorted).toEqual(['dead:a', 'dead:b', 'dead:d', 'critical:c', 'endangered:e', 'unknown:u', 'alive:z']);
  });

  it('does not mutate its input', () => {
    const input = [finding('alive', 1), finding('dead', -1)];
    const copy = [...input];
    sortFindings(input);
    expect(input).toEqual(copy);
  });

  it('covers every status exactly once in STATUS_ORDER', () => {
    expect([...STATUS_ORDER].sort()).toEqual(['alive', 'critical', 'dead', 'endangered', 'unknown']);
  });
});

describe('hasDeathNotices', () => {
  const result = (byStatus: Partial<Record<EolStatus, number>>): ScanResult => ({
    findings: [],
    requirements: [], // CHANGED: new ScanResult field
    supportUnconfirmed: [], // CHANGED: new ScanResult field
    hookContext: '',
    summary: {
      scannedAt: '',
      totalArtifacts: 0,
      byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0, ...byStatus },
    },
  });

  it('is true for dead or critical, false otherwise', () => {
    expect(hasDeathNotices(result({ dead: 1 }))).toBe(true);
    expect(hasDeathNotices(result({ critical: 1 }))).toBe(true);
    expect(hasDeathNotices(result({ endangered: 3, alive: 1, unknown: 2 }))).toBe(false);
  });
});

describe('scanRepo read policy', () => {
  const noData: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
  const clock = { now: () => new Date('2026-11-29T00:00:00Z') };

  it('never opens files that no scanner reads, and still finds declarations', async () => {
    const opened: string[] = [];
    const enc = new TextEncoder();
    const entry = (path: string, text: string): FileEntry => {
      const bytes = enc.encode(text);
      return { path, size: bytes.length, read: async () => { opened.push(path); return bytes; } };
    };
    const result = await scanRepo({
      fileReader: {
        list: async () => [
          entry('.nvmrc', '20\n'),
          // CHANGED from 'README.md': a root README is now read for documented requirements.
          entry('docs/README.md', 'FROM ubuntu:22.04 "text-davinci-003"'),
          entry('docs/logo.png', 'png'),
          entry('node_modules/x/package.json', '{"engines":{"node":"16"}}'),
        ],
      },
      httpClient: noData,
      clock,
    });
    expect(opened).toEqual(['.nvmrc']);
    expect(result.findings.map(f => `${f.artifact.product} ${f.artifact.cycle}`)).toEqual(['nodejs 20']);
  });

  it('reads at most 16 files at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    const enc = new TextEncoder();
    const files: FileEntry[] = Array.from({ length: 60 }, (_, i) => ({
      path: `src/f${i}.ts`,
      size: 10,
      read: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise(r => setTimeout(r, 1));
        inFlight -= 1;
        return enc.encode('export {};\n');
      },
    }));
    await scanRepo({ fileReader: { list: async () => files }, httpClient: noData, clock });
    expect(peak).toBeLessThanOrEqual(16);
    expect(peak).toBeGreaterThan(1);
  });
});
