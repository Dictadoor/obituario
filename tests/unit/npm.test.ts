/**
 * Obituario – npm lifecycle results: Vite's supported-versions policy, the
 * package-lock.json scanner, and the scan that puts them in the main report.
 *
 * Deterministic and offline. The Vite release list is
 * tests/fixtures/npm/vite-versions.recorded.json (version keys from the npm
 * registry, recorded 2026-12-04); the Patitas Vet files are its package.json
 * and a package-lock.json cut down to the root and its direct dependencies.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeFileReader } from '../../src/adapters/NodeFileReader.js';
import type { HttpClient, FileEntry, Clock } from '../../src/core/ports.js';
import { createNpmPolicyFetcher, hasNpmPolicy, releaseLines, viteTier } from '../../src/core/npmPolicy.js';
import { evaluateEol } from '../../src/core/evaluator.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import { npmLockScanner } from '../../src/core/scanners/npmLockScanner.js';
import { aiModelScanner } from '../../src/core/scanners/aiModelScanner.js';
import { nodeRuntimeUnknown, renderText } from '../../src/core/textReport.js';
import { scanVerdict } from '../../src/core/report.js';

const RECORDED = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/npm/vite-versions.recorded.json', import.meta.url)), 'utf8')) as {
  versions: string[];
};
const VERSIONS = RECORDED.versions;
const PATITAS = fileURLToPath(new URL('../fixtures/npm/patitas-vet', import.meta.url));
const clock: Clock = { now: () => new Date('2026-12-04T12:00:00Z') };
const REGISTRY_VITE = 'https://registry.npmjs.org/vite';

const enc = new TextEncoder();
const entry = (path: string, text: string): FileEntry => {
  const bytes = enc.encode(text);
  return { path, size: bytes.length, read: async () => bytes };
};

/** The npm registry with the recorded Vite list; everything else 404. Records every request. */
function registry(versions: readonly string[] | null = VERSIONS): HttpClient & { calls: Array<{ url: string; accept: string | undefined }> } {
  const calls: Array<{ url: string; accept: string | undefined }> = [];
  return {
    calls,
    async get(url, options) {
      calls.push({ url, accept: options?.accept });
      if (url === REGISTRY_VITE && versions !== null) {
        return { ok: true, status: 200, json: async () => ({ name: 'vite', versions: Object.fromEntries(versions.map(v => [v, {}])) }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
  };
}

// ─── Vite's policy ───────────────────────────────────────────────────────────

describe("Vite's supported-versions policy, applied to the recorded releases", () => {
  it('finds the release lines vite.dev/releases listed on the recording date', () => {
    expect(releaseLines(VERSIONS).slice(0, 6)).toEqual([
      { line: '8.4', latest: '8.4.1' },
      { line: '8.3', latest: '8.3.8' },
      { line: '8.2', latest: '8.2.6' },
      { line: '8.1', latest: '8.1.7' },
      { line: '8.0', latest: '8.0.16' },
      { line: '7.3', latest: '7.3.8' },
    ]);
  });

  it.each([
    ['8.4.1', 'regular'],
    ['8.4.0', 'regular'],
    ['8.3.2', 'important'],
    ['7.3.1', 'important'],
    ['7.3.8', 'important'],
    ['8.2.0', 'security'],
    ['6.4.6', 'security'],
    ['8.1.7', 'unsupported'],
    ['7.2.7', 'unsupported'],
    ['6.3.5', 'unsupported'],
    ['5.4.21', 'unsupported'],
  ])('vite %s: %s', (version, tier) => {
    expect(viteTier(version, VERSIONS)?.tier).toBe(tier);
  });

  it.each(['8.4.0-beta.2', '6.0.0-alpha.24', '9.0.0', '7.3.99', 'latest', '^7.3.1'])('cannot confirm %s (pre-release or never published)', version => {
    expect(viteTier(version, VERSIONS)).toBeNull();
  });

  it('moves the lines when a new major ships: the rules, not a fixed list, decide', () => {
    const future = [...VERSIONS, '9.0.0'];
    expect(viteTier('9.0.0', future)?.tier).toBe('regular');
    // 8.4 is both the previous minor and the previous major's latest minor.
    expect(viteTier('8.4.1', future)?.tier).toBe('important');
    expect(viteTier('8.3.8', future)?.tier).toBe('security');
    expect(viteTier('7.3.8', future)?.tier).toBe('security');
    expect(viteTier('8.2.6', future)?.tier).toBe('unsupported');
    expect(viteTier('6.4.6', future)?.tier).toBe('unsupported');
  });

  it('is the only npm package with a policy; React and the rest are never looked up', () => {
    expect(hasNpmPolicy('vite')).toBe(true);
    for (const name of ['react', 'react-dom', '@vitejs/plugin-react', 'toString', '__proto__']) expect(hasNpmPolicy(name)).toBe(false);
  });
});

describe('npm policy fetcher', () => {
  it('reads the abbreviated registry document once per scan and classifies with no date', async () => {
    const http = registry();
    const lookup = createNpmPolicyFetcher(http);
    const info = await lookup('vite', '7.3.1');
    await lookup('vite', '8.4.1');
    expect(info).toEqual({
      eolDate: null,
      supportPolicy: { tier: 'important', line: '7.3', publisher: 'Vite' },
      latestRelease: '7.3.8',
      sourceUrl: 'https://vite.dev/releases',
    });
    expect(evaluateEol(info, clock)).toEqual({ status: 'alive', daysUntilEol: null });
    expect(http.calls).toEqual([{ url: REGISTRY_VITE, accept: 'application/vnd.npm.install-v1+json' }]);
  });

  it('marks an unsupported line dead with no date, naming the current line as the move', async () => {
    const info = await createNpmPolicyFetcher(registry())('vite', '5.4.21');
    expect(info).toMatchObject({ eolDate: null, supportPolicy: { tier: 'unsupported', line: '5.4' }, successor: '8.4' });
    expect(evaluateEol(info, clock)).toEqual({ status: 'dead', daysUntilEol: null });
  });

  it('leaves support unknown when the registry cannot be read or the version cannot be confirmed', async () => {
    expect(await createNpmPolicyFetcher(registry(null))('vite', '7.3.1')).toEqual({ eolDate: null });
    expect(await createNpmPolicyFetcher(registry())('vite', '8.4.0-beta.2')).toEqual({ eolDate: null });
    const broken: HttpClient = { get: async () => ({ ok: true, status: 200, json: async () => ({ versions: ['7.3.1'] }) }) };
    expect(await createNpmPolicyFetcher(broken)('vite', '7.3.1')).toEqual({ eolDate: null });
    const throwing: HttpClient = { get: async () => { throw new TypeError('offline'); } };
    expect(await createNpmPolicyFetcher(throwing)('vite', '7.3.1')).toEqual({ eolDate: null });
    const http = registry();
    expect(await createNpmPolicyFetcher(http)('react', '19.2.4')).toEqual({ eolDate: null });
    expect(http.calls).toEqual([]);
  });
});

// ─── The lockfile scanner ────────────────────────────────────────────────────

describe('npmLockScanner', () => {
  it('reads each direct dependency of Patitas Vet: resolved version from the lockfile, range from package.json', async () => {
    const found = await npmLockScanner(await new NodeFileReader(PATITAS).list());
    expect(found).toHaveLength(15);
    const vite = found.find(a => a.product === 'vite');
    expect(vite).toEqual({
      ecosystem: 'npm',
      product: 'vite',
      cycle: '7.3.1',
      locations: [
        { file: 'package-lock.json', line: 334, raw: '"version": "7.3.1"', evidence: 'lockfile' },
        { file: 'package.json', line: 29, raw: '"vite": "^7.3.1"', evidence: 'requirement' },
      ],
    });
    expect(found.find(a => a.product === 'react')).toMatchObject({
      cycle: '19.2.4',
      locations: [{ file: 'package-lock.json', evidence: 'lockfile' }, { file: 'package.json', line: 13, raw: '"react": "^19.2.0"' }],
    });
    // Transitive dependencies are never reported.
    expect(found.map(a => a.product)).not.toContain('rollup');
  });

  it('reads lockfile v1 with its package.json, in a nested project', async () => {
    const found = await npmLockScanner([
      entry('web/package.json', '{\n  "devDependencies": {\n    "vite": "~4.5.0"\n  }\n}\n'),
      entry('web/package-lock.json', '{\n  "lockfileVersion": 1,\n  "dependencies": {\n    "vite": {\n      "version": "4.5.3"\n    }\n  }\n}\n'),
    ]);
    expect(found).toEqual([{
      ecosystem: 'npm', product: 'vite', cycle: '4.5.3',
      locations: [
        { file: 'web/package-lock.json', line: 5, raw: '"version": "4.5.3"', evidence: 'lockfile' },
        { file: 'web/package.json', line: 3, raw: '"vite": "~4.5.0"', evidence: 'requirement' },
      ],
    }]);
  });

  it('falls back to the lockfile root when package.json is not there, and pairs each lockfile with its own folder', async () => {
    const lock = (name: string, version: string) =>
      JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { [name]: '*' } }, [`node_modules/${name}`]: { version } } }, null, 2);
    const found = await npmLockScanner([entry('a/package-lock.json', lock('vite', '8.4.1')), entry('b/npm-shrinkwrap.json', lock('react', '19.2.4'))]);
    expect(found.map(a => `${a.product}@${a.cycle} ${a.locations.map(l => `${l.file}:${l.line}`).join(' ')}`)).toEqual([
      'vite@8.4.1 a/package-lock.json:10',
      'react@19.2.4 b/npm-shrinkwrap.json:10',
    ]);
  });

  it('skips workspace links, non-registry sources, missing entries and broken files', async () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { local: '*', fromgit: 'github:x/y', missing: '^1.0.0', ok: '^2.0.0' } },
        'node_modules/local': { resolved: 'packages/local', link: true },
        'node_modules/fromgit': { version: 'git+ssh://git@github.com/x/y.git#abc' },
        'node_modules/ok': { version: '2.1.0' },
      },
    }, null, 2);
    expect((await npmLockScanner([entry('package-lock.json', lock)])).map(a => a.product)).toEqual(['ok']);
    expect(await npmLockScanner([entry('package-lock.json', 'not json'), entry('package.json', '[')])).toEqual([]);
    expect(await npmLockScanner([entry('yarn.lock', 'vite@^7: version "7.3.1"')])).toEqual([]);
  });

  it('skips aliases and Git, URL and local sources, by declared range or by lockfile entry', async () => {
    const declared = {
      vite: '^7.3.1',
      'vite-alias': 'npm:vite@^7.3.1',
      fromgit: 'git+https://github.com/x/y.git#v1.0.0',
      shorthand: 'user/repo#main',
      hosted: 'github:user/repo',
      tarball: 'https://example.com/pkg-1.0.0.tgz',
      local: 'file:../local',
      linked: 'link:../linked',
      ws: 'workspace:*',
      renamed: '^2.0.0',
      gitlocked: '^3.0.0',
      pathlocked: '^4.0.0',
    };
    const entry1 = (version: string, extra: Record<string, unknown> = {}) => ({ version, resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`, ...extra });
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: declared },
        'node_modules/vite': entry1('7.3.1'),
        'node_modules/vite-alias': entry1('7.3.1', { name: 'vite' }),
        'node_modules/fromgit': { version: '1.0.0', resolved: 'git+ssh://git@github.com/x/y.git#abc123' },
        'node_modules/shorthand': entry1('1.0.0'),
        'node_modules/hosted': entry1('1.0.0'),
        'node_modules/tarball': entry1('1.0.0'),
        'node_modules/local': entry1('1.0.0'),
        'node_modules/linked': entry1('1.0.0'),
        'node_modules/ws': entry1('1.0.0'),
        // Declared as registry ranges, but the lockfile says otherwise.
        'node_modules/renamed': entry1('2.1.0', { name: 'other-package' }),
        'node_modules/gitlocked': { version: '3.0.0', resolved: 'git+https://github.com/x/z.git#def456' },
        'node_modules/pathlocked': { version: '4.0.0', resolved: 'packages/pathlocked' },
      },
    }, null, 2);
    const manifest = JSON.stringify({ dependencies: declared }, null, 2);
    const found = await npmLockScanner([entry('package.json', manifest), entry('package-lock.json', lock)]);
    expect(found.map(a => `${a.product}@${a.cycle}`)).toEqual(['vite@7.3.1']);

    const v1 = JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: '1.0.0', resolved: 'file:../a' }, b: { version: '2.0.0', resolved: 'https://registry.npmjs.org/b/-/b-2.0.0.tgz' } } });
    const v1Found = await npmLockScanner([entry('package.json', '{"dependencies":{"a":"^1.0.0","b":"^2.0.0"}}'), entry('package-lock.json', v1)]);
    expect(v1Found.map(a => `${a.product}@${a.cycle}`)).toEqual(['b@2.0.0']);
  });

  it('prefers npm-shrinkwrap.json over package-lock.json in the same folder, as npm does', async () => {
    const lock = (version: string) =>
      JSON.stringify({ lockfileVersion: 3, packages: { '': { devDependencies: { vite: '^7.3.0' } }, 'node_modules/vite': { version } } }, null, 2);
    const manifest = '{\n  "devDependencies": {\n    "vite": "^7.3.0"\n  }\n}\n';
    const found = await npmLockScanner([
      entry('package.json', manifest),
      entry('package-lock.json', lock('7.3.1')),
      entry('npm-shrinkwrap.json', lock('7.3.8')),
      // Another folder keeps its own package-lock.json.
      entry('tools/package.json', manifest),
      entry('tools/package-lock.json', lock('7.3.2')),
    ]);
    expect(found.map(a => `${a.product}@${a.cycle} ${a.locations[0]?.file}`)).toEqual([
      'vite@7.3.8 npm-shrinkwrap.json',
      'vite@7.3.2 tools/package-lock.json',
    ]);
  });

  it('respects a valid package.json with no direct dependencies, instead of falling back to the lockfile root', async () => {
    const lock = JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { vite: '^7.3.1' } }, 'node_modules/vite': { version: '7.3.1' } } }, null, 2);
    expect(await npmLockScanner([entry('package.json', '{"name":"empty"}'), entry('package-lock.json', lock)])).toEqual([]);
    expect(await npmLockScanner([entry('package.json', '{"name":"empty","dependencies":{}}'), entry('package-lock.json', lock)])).toEqual([]);
    // An unreadable package.json is not an authority, so the lockfile root still stands in.
    expect((await npmLockScanner([entry('package.json', '{ broken'), entry('package-lock.json', lock)])).map(a => a.product)).toEqual(['vite']);
  });

  it('keeps the AI model scanner out of lockfiles', async () => {
    const lock = '{"packages":{"node_modules/x":{"version":"1.0.0","description":"text-davinci-003"}}}';
    expect(await aiModelScanner([entry('package-lock.json', lock)])).toEqual([]);
    expect(await aiModelScanner([entry('config.json', lock)])).toHaveLength(1);
  });
});

// ─── The main report ─────────────────────────────────────────────────────────

describe('scanRepo over Patitas Vet', () => {
  it('reports Vite 7.3.1 as supported in the tally, React unconfirmed, and the Node.js runtime unknown', async () => {
    const http = registry();
    const result = await scanRepo({ fileReader: new NodeFileReader(PATITAS), httpClient: http, clock });

    expect(result.findings).toHaveLength(1);
    const [vite] = result.findings;
    expect(vite?.artifact).toMatchObject({ ecosystem: 'npm', product: 'vite', cycle: '7.3.1' });
    expect(vite?.status).toBe('alive');
    expect(vite?.daysUntilEol).toBeNull();
    expect(vite?.eolInfo).toMatchObject({ eolDate: null, sourceUrl: 'https://vite.dev/releases', supportPolicy: { tier: 'important', line: '7.3' } });
    expect(vite?.migrationPlan).toContain('is supported under Vite\'s release policy');
    expect(vite?.migrationPlan).toContain('WHERE `vite 7.3.1` is in the 7.3 release line, which receives important fixes and security patches,');
    expect(vite?.migrationPlan).toContain('The newest 7.3 release is 7.3.8.');
    expect(vite?.migrationPlan).toContain('Vite publishes support rules, not end-of-life dates, so this plan has no deadline.');
    expect(result.summary).toMatchObject({ totalArtifacts: 1, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 1, unknown: 0 } });

    expect(result.supportUnconfirmed).toHaveLength(14);
    expect(result.supportUnconfirmed.find(p => p.product === 'react')).toMatchObject({ cycle: '19.2.4' });
    expect(result.supportUnconfirmed.map(p => p.product)).not.toContain('vite');

    // Nothing declares the Node.js version the project runs on.
    expect(result.findings.some(f => f.artifact.product === 'nodejs')).toBe(false);
    expect(nodeRuntimeUnknown(result)).toBe(true);
    expect(scanVerdict(result)).toBe('no-end-of-support');

    // One registry read, for Vite only; React and the others are never looked up anywhere.
    expect(http.calls).toEqual([{ url: REGISTRY_VITE, accept: 'application/vnd.npm.install-v1+json' }]);
  });

  it('prints the same in the text report', async () => {
    const result = await scanRepo({ fileReader: new NodeFileReader(PATITAS), httpClient: registry(), clock });
    const text = renderText(result, 'patitas-vet');
    expect(text).toMatch(/^ALIVE\s+vite 7\.3\.1 · supported under Vite's release policy: important fixes and security patches \(7\.3 line\), no end-of-life date published/m);
    expect(text).toContain('package-lock.json:334 (resolved in lockfile), package.json:29 (version requirement)');
    expect(text).toContain('https://vite.dev/releases');
    expect(text).toContain('Support unconfirmed (no reliable lifecycle data; not evaluated):');
    expect(text).toMatch(/^UNCONFIRMED react 19\.2\.4 {2}package-lock\.json:\d+ \(resolved in lockfile\), package\.json:13 \(version requirement\)$/m);
    expect(text).toContain('Node.js runtime: the installed version is unknown. No scanned file declares it.');
    expect(text).toContain('No version with lifecycle data is past or within a year of its end of life.');
  });

  it('shows Vite as Unknown, still in the main report, when the registry cannot be read', async () => {
    const result = await scanRepo({ fileReader: new NodeFileReader(PATITAS), httpClient: registry(null), clock });
    expect(result.findings.map(f => `${f.artifact.product} ${f.artifact.cycle} ${f.status}`)).toEqual(['vite 7.3.1 unknown']);
    expect(scanVerdict(result)).toBe('support-unconfirmed');
  });

  it('reports an unsupported Vite line as dead with no countdown, and in the hook context', async () => {
    const files = [
      entry('package.json', '{\n  "devDependencies": {\n    "vite": "^5.0.0"\n  }\n}\n'),
      entry('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: { '': { devDependencies: { vite: '^5.0.0' } }, 'node_modules/vite': { version: '5.4.21' } } }, null, 2)),
    ];
    const result = await scanRepo({ fileReader: { list: async () => files }, httpClient: registry(), clock });
    const [vite] = result.findings;
    expect(vite).toMatchObject({ status: 'dead', daysUntilEol: null, eolInfo: { supportPolicy: { tier: 'unsupported', line: '5.4' }, successor: '8.4' } });
    expect(vite?.migrationPlan).toContain('the developer SHALL upgrade to **vite 8.4**.');
    expect(JSON.parse(result.hookContext)).toEqual({ dead: 1, critical: 0, top: [{ p: 'vite', c: '5.4.21', f: 'package-lock.json:10' }] });
  });

  it('keeps Node.js 18 from a Dockerfile, so the runtime is not unknown there', async () => {
    const eol: HttpClient = {
      async get(url) {
        if (url === 'https://endoflife.date/api/nodejs/18.json') return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) };
        return registry().get(url, { accept: 'application/vnd.npm.install-v1+json' });
      },
    };
    const files = [
      entry('Dockerfile', '# syntax=docker/dockerfile:1\n\nFROM python:alpine AS base\n\nFROM base AS build\n\nWORKDIR /app\nFROM node:18-alpine AS app-base\n'),
      ...(await new NodeFileReader(PATITAS).list()),
    ];
    const result = await scanRepo({ fileReader: { list: async () => files }, httpClient: eol, clock });
    const node = result.findings.find(f => f.artifact.product === 'nodejs');
    expect(node).toMatchObject({ status: 'dead', artifact: { ecosystem: 'docker', cycle: '18', locations: [{ file: 'Dockerfile', line: 8 }] } });
    expect(nodeRuntimeUnknown(result)).toBe(false);
    expect(result.findings.find(f => f.artifact.product === 'vite')?.status).toBe('alive');
  });
});
