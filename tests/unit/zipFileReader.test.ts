/**
 * Obituario – ZipFileReader (FR-02): path normalisation, exclusions, and
 * archive limits for untrusted ZIP input. Archives are built in memory.
 */

import { describe, it, expect } from 'vitest';
import { wrapperRoot, ZipFileReader } from '../../src/adapters/ZipFileReader.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveErrorCode } from '../../src/core/archiveLimits.js';
import { makeZip, makeZipball } from '../helpers/zip.js';

const decoder = new TextDecoder();

async function codeOf(promise: Promise<unknown>): Promise<ArchiveErrorCode | 'no-error'> {
  try {
    await promise;
    return 'no-error';
  } catch (error) {
    if (error instanceof ArchiveError) return error.code;
    throw error;
  }
}

describe('ZipFileReader – listing', () => {
  it('strips the single GitHub zipball root folder', async () => {
    const zip = makeZipball({ '.nvmrc': '18.20.0\n', 'src/index.ts': 'export {};\n' });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['.nvmrc', 'src/index.ts']);
  });

  it('keeps paths as stored when there is no single common root', async () => {
    const zip = makeZip({ 'go.mod': 'module m\n\ngo 1.21\n', 'app/Dockerfile': 'FROM node:18\n' });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['app/Dockerfile', 'go.mod']);
  });

  it('keeps paths as stored when files sit in two different top-level folders', async () => {
    const zip = makeZip({ 'a/x.txt': '1', 'b/y.txt': '2' });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['a/x.txt', 'b/y.txt']);
  });

  it('returns file bytes through read() and the real size', async () => {
    const zip = makeZipball({ '.nvmrc': '18.20.0\n' });
    const [file] = await new ZipFileReader(zip).list();
    expect(file?.size).toBe(8);
    expect(decoder.decode(await file?.read())).toBe('18.20.0\n');
  });

  it('returns entries sorted by path for deterministic scans', async () => {
    const zip = makeZipball({ 'z.txt': '1', 'a.txt': '2', 'm/b.txt': '3' });
    const files = await new ZipFileReader(zip).list();
    const paths = files.map(f => f.path);
    expect(paths).toEqual([...paths].sort());
  });

  it('normalises backslash separators and a leading ./', async () => {
    const zip = makeZip({ 'root\\src\\a.txt': '1', './root/b.txt': '2' });
    const paths = (await new ZipFileReader(zip).list()).map(f => f.path);
    expect(paths).toEqual(['b.txt', 'src/a.txt']);
  });

  it('returns an empty list for an empty archive', async () => {
    expect(await new ZipFileReader(makeZip({})).list()).toEqual([]);
  });
});

describe('ZipFileReader – dot-folder roots are repository paths, not wrappers (regression)', () => {
  const ci = 'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-22.04\n    steps:\n      - uses: actions/checkout@v3\n';

  it('keeps .github/workflows/ci.yml when it is the only file in the archive', async () => {
    const files = await new ZipFileReader(makeZip({ '.github/workflows/ci.yml': ci })).list();
    expect(files.map(f => f.path)).toEqual(['.github/workflows/ci.yml']);
  });

  it('finds the workflow declarations end to end (previously zero findings)', async () => {
    const reader = new ZipFileReader(makeZip({ '.github/workflows/ci.yml': ci }));
    const http = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
    const result = await scanRepo({ fileReader: reader, httpClient: http, clock: { now: () => new Date('2026-11-29T00:00:00Z') } });
    expect(result.findings.map(f => `${f.artifact.product} ${f.artifact.cycle} @ ${f.artifact.locations[0]?.file}:${f.artifact.locations[0]?.line}`).sort()).toEqual([
      'actions/checkout 3 @ .github/workflows/ci.yml:7',
      'ubuntu 22.04 @ .github/workflows/ci.yml:5',
    ]);
  });

  it('still strips a GitHub zipball wrapper around .github', async () => {
    const files = await new ZipFileReader(makeZipball({ '.github/workflows/ci.yml': ci })).list();
    expect(files.map(f => f.path)).toEqual(['.github/workflows/ci.yml']);
  });

  it('still strips a "Download ZIP" style repo-branch wrapper', async () => {
    const files = await new ZipFileReader(makeZip({ 'obituario-main/.nvmrc': '18\n', 'obituario-main/.github/workflows/ci.yml': ci })).list();
    expect(files.map(f => f.path)).toEqual(['.github/workflows/ci.yml', '.nvmrc']);
  });

  it.each([
    [['.github/workflows/ci.yml', '.github/dependabot.yml'], null],
    [['.circleci/config.yml'], null],
    [['repo-main/a.txt', 'repo-main/b/c.txt'], 'repo-main'],
    [['a.txt', 'repo-main/b.txt'], null],
    [[], null],
  ])('wrapperRoot(%j) = %j', (paths, expected) => {
    expect(wrapperRoot(paths)).toBe(expected);
  });
});

describe('ZipFileReader – exclusions (FR-30..FR-34)', () => {
  it('drops excluded directories, lockfiles and minified files', async () => {
    const zip = makeZipball({
      '.nvmrc': '18',
      'node_modules/x/index.js': 'x',
      'dist/app.js': 'x',
      'package-lock.json': '{}',
      'static/app.min.js': 'x',
    });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['.nvmrc']);
  });

  it('skips a file over the per-file limit but keeps the rest', async () => {
    const big = 'x'.repeat(DEFAULT_ARCHIVE_LIMITS.maxFileBytes + 1);
    const zip = makeZipball({ 'big.txt': big, 'small.txt': 'ok' });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['small.txt']);
  });

  it('keeps a file exactly at the per-file limit', async () => {
    const edge = 'x'.repeat(DEFAULT_ARCHIVE_LIMITS.maxFileBytes);
    const zip = makeZipball({ 'edge.txt': edge });
    const files = await new ZipFileReader(zip).list();
    expect(files.map(f => f.path)).toEqual(['edge.txt']);
  });
});

describe('ZipFileReader – limits and hostile input', () => {
  it('rejects an archive larger than maxArchiveBytes', async () => {
    const zip = makeZipball({ 'a.txt': 'hello' });
    const reader = new ZipFileReader(zip, { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: zip.length - 1 });
    expect(await codeOf(reader.list())).toBe('archive-too-large');
  });

  it('accepts an archive exactly at maxArchiveBytes', async () => {
    const zip = makeZipball({ 'a.txt': 'hello' });
    const reader = new ZipFileReader(zip, { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: zip.length });
    expect(await codeOf(reader.list())).toBe('no-error');
  });

  it('rejects more entries than maxEntries', async () => {
    const zip = makeZip({ 'a.txt': '1', 'b.txt': '2', 'c.txt': '3', 'd.txt': '4' });
    const reader = new ZipFileReader(zip, { ...DEFAULT_ARCHIVE_LIMITS, maxEntries: 3 });
    expect(await codeOf(reader.list())).toBe('too-many-entries');
  });

  it('accepts exactly maxEntries entries', async () => {
    const zip = makeZip({ 'a.txt': '1', 'b.txt': '2', 'c.txt': '3' });
    const reader = new ZipFileReader(zip, { ...DEFAULT_ARCHIVE_LIMITS, maxEntries: 3 });
    expect(await codeOf(reader.list())).toBe('no-error');
  });

  it('rejects a zip bomb: tiny archive that declares a huge expansion', async () => {
    // 3 MB of zeros compresses to a few kilobytes but declares 3 MB of output.
    const zip = makeZip({ 'bomb.txt': '\0'.repeat(3 * 1024 * 1024) });
    expect(zip.length).toBeLessThan(50_000);
    const reader = new ZipFileReader(zip, { ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 1024 * 1024 });
    expect(await codeOf(reader.list())).toBe('uncompressed-too-large');
  });

  it('counts skipped oversize files toward the uncompressed total', async () => {
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxFileBytes: 10, maxTotalUncompressedBytes: 25 };
    const zip = makeZip({ 'a.txt': 'x'.repeat(20), 'b.txt': 'y'.repeat(20) });
    expect(await codeOf(new ZipFileReader(zip, limits).list())).toBe('uncompressed-too-large');
  });

  it.each([
    ['parent traversal', '../evil.txt'],
    ['nested traversal', 'root/../../evil.txt'],
    ['absolute path', '/etc/passwd'],
    ['windows drive', 'C:/Windows/evil.txt'],
    ['backslash traversal', '..\\evil.txt'],
  ])('rejects an unsafe path: %s', async (_label, name) => {
    const zip = makeZip({ [name]: 'x', 'ok.txt': 'ok' });
    expect(await codeOf(new ZipFileReader(zip).list())).toBe('unsafe-path');
  });

  it('rejects bytes that are not a ZIP archive', async () => {
    const reader = new ZipFileReader(new TextEncoder().encode('this is not a zip file at all'));
    expect(await codeOf(reader.list())).toBe('invalid-zip');
  });

  it('rejects a truncated archive', async () => {
    const zip = makeZipball({ 'a.txt': 'hello world '.repeat(50) });
    const reader = new ZipFileReader(zip.subarray(0, Math.floor(zip.length / 2)));
    expect(await codeOf(reader.list())).toBe('invalid-zip');
  });

  it('never puts unsafe names in the error message', async () => {
    const zip = makeZip({ '../ghp_SECRET_name.txt': 'x' });
    try {
      await new ZipFileReader(zip).list();
      expect.unreachable('should throw');
    } catch (error) {
      expect((error as Error).message).not.toContain('ghp_SECRET_name');
    }
  });
});
