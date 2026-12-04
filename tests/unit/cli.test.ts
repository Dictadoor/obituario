/**
 * Obituario – CLI (NFR-10): arguments, targets, output formats and exit codes.
 * Directories are read from tests/fixtures/sample-repo; ZIP files and GitHub
 * downloads come from injected fakes, so no network or temp files are used.
 */

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FetchLike } from '../../src/adapters/githubHttp.js';
import { DEFAULT_ARCHIVE_LIMITS } from '../../src/core/archiveLimits.js';
import type { HttpClient } from '../../src/core/ports.js';
import { EXIT_DEATH_NOTICES, EXIT_ERROR, EXIT_OK, renderText, runCli, USAGE, type CliFs } from '../../src/cli/run.js';
import { makeZipball } from '../helpers/zip.js';

const SAMPLE_REPO = fileURLToPath(new URL('../fixtures/sample-repo', import.meta.url));
const clock = { now: () => new Date('2026-11-29T12:00:00Z') };

const noData: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
const node18Dead: HttpClient = {
  get: async url => (url.endsWith('/api/nodejs/18.json')
    ? { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) }
    : { ok: false, status: 404, json: async () => null }),
};

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) }, out, err };
}

function zipFs(data: Uint8Array, size = data.length): CliFs {
  return {
    stat: async () => ({ isDirectory: () => false, isFile: () => true, size }),
    readFile: async () => data,
  };
}

describe('obituario CLI – arguments', () => {
  it.each([['--help'], ['-h'], ['help']])('%s prints usage and exits 0', async flag => {
    const c = capture();
    expect(await runCli([flag], { io: c.io })).toBe(EXIT_OK);
    expect(c.out.join('')).toBe(USAGE);
  });

  it.each([[[]], [['scan']], [['report', '.']], [['scan', 'a', 'b']], [['scan', '--verbose']]])(
    'rejects %j with usage on stderr and exit 2',
    async argv => {
      const c = capture();
      expect(await runCli(argv, { io: c.io })).toBe(EXIT_ERROR);
      expect(c.err.join('')).toContain('Usage: obituario scan');
      expect(c.out).toHaveLength(0);
    },
  );
});

describe('obituario CLI – local directory', () => {
  it('exits 1 when something is dead and prints the broadsheet', async () => {
    const c = capture();
    const code = await runCli(['scan', SAMPLE_REPO], { io: c.io, http: node18Dead, clock });
    expect(code).toBe(EXIT_DEATH_NOTICES);
    const text = c.out.join('');
    expect(text).toContain('OBITUARIO · 2026-11-29');
    expect(text).toMatch(/^DEAD\s+nodejs 18 · end of life 2025-04-30 \(578 days ago\)/m);
    expect(text).toContain('.nvmrc:1');
    expect(text).toContain('https://endoflife.date/nodejs');
    expect(text).not.toContain('vendor/legacy');
  });

  it('exits 0 when nothing is dead or critical (everything unknown)', async () => {
    const c = capture();
    expect(await runCli(['scan', SAMPLE_REPO], { io: c.io, http: noData, clock })).toBe(EXIT_OK);
    expect(c.out.join('')).toContain('no lifecycle data found');
  });

  it('prints JSON with --json, anywhere in the arguments', async () => {
    for (const argv of [['scan', SAMPLE_REPO, '--json'], ['--json', 'scan', SAMPLE_REPO]]) {
      const c = capture();
      expect(await runCli(argv, { io: c.io, http: node18Dead, clock })).toBe(EXIT_DEATH_NOTICES);
      const parsed = JSON.parse(c.out.join('')) as { source: string; summary: { totalArtifacts: number; byStatus: { dead: number } } };
      expect(parsed.source).toBe(SAMPLE_REPO);
      expect(parsed.summary.byStatus.dead).toBeGreaterThan(0);
      expect(parsed.summary.totalArtifacts).toBeGreaterThan(5);
    }
  });

  it('exits 2 for a path that does not exist', async () => {
    const c = capture();
    expect(await runCli(['scan', `${SAMPLE_REPO}-missing`], { io: c.io, http: noData, clock })).toBe(EXIT_ERROR);
    expect(c.err.join('')).toContain('no such file or directory');
  });
});

describe('obituario CLI – ZIP archive', () => {
  it('scans a ZIP archive', async () => {
    const c = capture();
    const fs = zipFs(makeZipball({ '.nvmrc': '18.20.0\n' }));
    expect(await runCli(['scan', 'repo.zip'], { io: c.io, fs, http: node18Dead, clock })).toBe(EXIT_DEATH_NOTICES);
    expect(c.out.join('')).toContain('.nvmrc:1');
  });

  it('refuses an oversize archive without reading it', async () => {
    const c = capture();
    let reads = 0;
    const fs: CliFs = {
      stat: async () => ({ isDirectory: () => false, isFile: () => true, size: DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes + 1 }),
      readFile: async () => { reads += 1; return new Uint8Array(); },
    };
    expect(await runCli(['scan', 'big.zip'], { io: c.io, fs, http: noData, clock })).toBe(EXIT_ERROR);
    expect(c.err.join('')).toContain('larger than the allowed size');
    expect(reads).toBe(0);
  });

  it('refuses a file that is not a ZIP and reports a corrupt archive', async () => {
    const c = capture();
    expect(await runCli(['scan', 'notes.txt'], { io: c.io, fs: zipFs(new Uint8Array(3)), http: noData, clock })).toBe(EXIT_ERROR);
    expect(c.err.join('')).toContain('must be a directory, a .zip archive');

    const bad = capture();
    expect(await runCli(['scan', 'broken.zip'], { io: bad.io, fs: zipFs(new TextEncoder().encode('not a zip')), http: noData, clock })).toBe(EXIT_ERROR);
    expect(bad.err.join('')).toContain('not a valid ZIP archive');
  });
});

describe('obituario CLI – GitHub', () => {
  it('downloads a public repository zipball and labels it', async () => {
    const urls: string[] = [];
    const fetch: FetchLike = async url => {
      urls.push(url);
      return new Response(makeZipball({ '.nvmrc': '18\n' }) as BodyInit);
    };
    const c = capture();
    expect(await runCli(['scan', 'https://github.com/octo/hello/tree/v1'], { io: c.io, fetch, http: node18Dead, clock })).toBe(EXIT_DEATH_NOTICES);
    expect(urls).toEqual(['https://api.github.com/repos/octo/hello/zipball/v1']);
    expect(c.out.join('')).toContain('Source: github.com/octo/hello (v1)');
  });

  it('accepts a URL without a scheme', async () => {
    const fetch: FetchLike = async () => new Response(makeZipball({ 'go.mod': 'module m\n\ngo 1.21\n' }) as BodyInit);
    const c = capture();
    expect(await runCli(['scan', 'github.com/octo/hello'], { io: c.io, fetch, http: noData, clock })).toBe(EXIT_OK);
    expect(c.out.join('')).toContain('Source: github.com/octo/hello');
  });

  it('rejects a URL with an embedded token and never prints it', async () => {
    let called = false;
    const fetch: FetchLike = async () => { called = true; return new Response(''); };
    const c = capture();
    expect(await runCli(['scan', 'https://ghp_SECRET123@github.com/octo/hello'], { io: c.io, fetch, http: noData, clock })).toBe(EXIT_ERROR);
    expect(called).toBe(false);
    expect([...c.err, ...c.out].join('')).not.toContain('ghp_SECRET123');
  });

  it('reports a GitHub failure with a fixed message', async () => {
    const fetch: FetchLike = async () => new Response('SECRET-BODY', { status: 404 });
    const c = capture();
    expect(await runCli(['scan', 'https://github.com/octo/private'], { io: c.io, fetch, http: noData, clock })).toBe(EXIT_ERROR);
    expect(c.err.join('')).toContain('Only public repositories');
    expect(c.err.join('')).not.toContain('SECRET-BODY');
  });

  it('reports an unexpected failure without its text', async () => {
    const fetch: FetchLike = async () => new Response(makeZipball({ '.nvmrc': '18\n' }) as BodyInit);
    const failingHttp: HttpClient = { get: async () => ({ ok: true, status: 200, json: async () => { throw new Error('ghp_LEAK'); } }) };
    const throwingClock = { now: () => { throw new Error('ghp_LEAK'); } };
    const c = capture();
    expect(await runCli(['scan', 'https://github.com/octo/hello'], { io: c.io, fetch, http: failingHttp, clock: throwingClock })).toBe(EXIT_ERROR);
    expect(c.err.join('')).toBe('obituario: Unexpected error while scanning.\n');
  });
});

describe('renderText', () => {
  it('says so when nothing was found', () => {
    const text = renderText(
      // CHANGED: ScanResult now carries requirements (ranges that are never evaluated).
      // CHANGED: ScanResult also lists npm packages whose support is unconfirmed.
      { findings: [], requirements: [], supportUnconfirmed: [], hookContext: '', summary: { scannedAt: '2026-11-29T00:00:00.000Z', totalArtifacts: 0, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 } } },
      'empty',
    );
    expect(text).toContain('0 declarations');
    expect(text).toContain('No declarations found.');
  });

  it('describes every kind of date, support and successor', () => {
    const base = { artifact: { ecosystem: 'nodejs' as const, product: 'nodejs', cycle: '24', locations: [{ file: 'f', line: 1, raw: '' }] }, migrationPlan: '' };
    const text = renderText(
      {
        hookContext: '',
        requirements: [], // CHANGED: new ScanResult field
        supportUnconfirmed: [], // CHANGED: new ScanResult field
        summary: { scannedAt: '2026-11-29T00:00:00.000Z', totalArtifacts: 3, byStatus: { dead: 1, critical: 0, endangered: 1, alive: 1, unknown: 0 } },
        findings: [
          { ...base, status: 'endangered', daysUntilEol: 100, eolInfo: { eolDate: '2027-03-09', supportDate: '2026-01-01', successor: '26' } },
          { ...base, status: 'alive', daysUntilEol: 900, eolInfo: { eolDate: '2029-05-17', supportDate: '2027-01-01' } },
          { ...base, status: 'alive', daysUntilEol: null, eolInfo: { eolDate: null, noEolPlanned: true } },
          { ...base, status: 'dead', daysUntilEol: null, eolInfo: { eolDate: null, deadWithUnknownDate: true } },
        ],
      },
      'x',
    );
    // scannedAt is 2026-11-29: a past support date "ended", a future one runs "until".
    expect(text).toContain('end of life 2027-03-09 (in 100 days) · support ended 2026-01-01 · migrate to 26');
    expect(text).toContain('support until 2027-01-01');
    expect(text).toContain('no end of life announced');
    expect(text).toContain('end of life confirmed, date not recorded');
  });
});
