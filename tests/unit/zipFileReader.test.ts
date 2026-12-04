/**
 * Obituario – ZipFileReader (FR-02): path normalisation, exclusions, and
 * archive limits for untrusted ZIP input. Archives are built in memory.
 */

import { describe, it, expect } from 'vitest';
import { classifyWrapper, gitArchiveCommit, wrapperRoot, ZipFileReader } from '../../src/adapters/ZipFileReader.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveErrorCode } from '../../src/core/archiveLimits.js';
import { FIXTURE_COMMIT, makeZip, makeZipball, withComment } from '../helpers/zip.js';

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

  // CHANGED (audit fix): this archive has no git archive comment, so its single
  // top-level folder "root" is part of the repository and is no longer stripped.
  // It used to expect ['b.txt', 'src/a.txt']. Normalisation is still what is tested.
  it('normalises backslash separators and a leading ./', async () => {
    const zip = makeZip({ 'root\\src\\a.txt': '1', './root/b.txt': '2' });
    const paths = (await new ZipFileReader(zip).list()).map(f => f.path);
    expect(paths).toEqual(['root/b.txt', 'root/src/a.txt']);
  });

  // CHANGED (QA audit, finding 4): a "repo-main" folder with a commit comment is
  // ambiguous (it may be a local git archive's real folder), so this test now
  // states that the archive is from GitHub. Normalisation is still what is tested.
  it('applies the same normalisation inside a GitHub archive, then strips its wrapper', async () => {
    const zip = withComment(makeZip({ 'repo-main\\src\\a.txt': '1', './repo-main/b.txt': '2' }), FIXTURE_COMMIT);
    const paths = (await new ZipFileReader(zip, undefined, { wrapper: 'github' }).list()).map(f => f.path);
    expect(paths).toEqual(['b.txt', 'src/a.txt']);
  });

  it('returns an empty list for an empty archive', async () => {
    expect(await new ZipFileReader(makeZip({})).list()).toEqual([]);
  });
});

const ci = 'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-22.04\n    steps:\n      - uses: actions/checkout@v3\n';

describe('ZipFileReader – dot-folder roots are repository paths, not wrappers (regression)', () => {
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

  // CHANGED (QA audit, finding 4): a branch download ("obituario-main/") looks
  // exactly like a local git archive of a repository whose only folder is
  // "obituario-main/". It used to be stripped automatically; it is now reported
  // as ambiguous, kept by default, and stripped when the user says it is GitHub's.
  it('reports a "Download ZIP" style repo-branch wrapper as ambiguous and strips it on request', async () => {
    const zip = makeZipball({ '.nvmrc': '18\n', '.github/workflows/ci.yml': ci }, 'obituario-main');
    expect(new ZipFileReader(zip).wrapper()).toEqual({ kind: 'ambiguous', root: 'obituario-main' });
    expect((await new ZipFileReader(zip).list()).map(f => f.path)).toEqual(['obituario-main/.github/workflows/ci.yml', 'obituario-main/.nvmrc']);
    const files = await new ZipFileReader(zip, undefined, { wrapper: 'github' }).list();
    expect(files.map(f => f.path)).toEqual(['.github/workflows/ci.yml', '.nvmrc']);
  });

  // CHANGED (audit fix): wrapperRoot now takes whether the archive is GitHub-generated.
  it.each([
    [['.github/workflows/ci.yml', '.github/dependabot.yml'], true, null],
    [['.circleci/config.yml'], true, null],
    [['repo-main/a.txt', 'repo-main/b/c.txt'], true, 'repo-main'],
    [['Dictadoor-obituario-e445536/a.txt'], true, 'Dictadoor-obituario-e445536'],
    [['infra/Dockerfile'], true, null],
    [['repo-main/a.txt', 'repo-main/b/c.txt'], false, null],
    [['infra/Dockerfile'], false, null],
    [['a.txt', 'repo-main/b.txt'], true, null],
    [[], true, null],
  ])('wrapperRoot(%j, github=%s) = %j', (paths, github, expected) => {
    expect(wrapperRoot(paths, github)).toBe(expected);
  });
});

describe('ZipFileReader – top-level folders that belong to the repository (audit regression)', () => {
  const http = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
  const clock = { now: () => new Date('2026-11-29T00:00:00Z') };
  const located = async (zip: Uint8Array) => {
    const result = await scanRepo({ fileReader: new ZipFileReader(zip), httpClient: http, clock });
    return result.findings.map(f => `${f.artifact.product} ${f.artifact.cycle} @ ${f.artifact.locations.map(l => `${l.file}:${l.line}`).join(', ')}`).sort();
  };

  it('reports infra/Dockerfile:1, not Dockerfile:1, for a ZIP holding only infra/Dockerfile', async () => {
    expect(await located(makeZip({ 'infra/Dockerfile': 'FROM node:18-alpine\nWORKDIR /app\n' }))).toEqual(['nodejs 18 @ infra/Dockerfile:1']);
  });

  it('reports .github/workflows/ci.yml for a ZIP holding only the workflow', async () => {
    expect(await located(makeZip({ '.github/workflows/ci.yml': ci }))).toEqual([
      'actions/checkout 3 @ .github/workflows/ci.yml:7',
      'ubuntu 22.04 @ .github/workflows/ci.yml:5',
    ]);
  });

  // CHANGED (QA audit, finding 4): the wrapper's short SHA must now match the
  // commit in the ZIP comment, as it does in a real API zipball. The fixture
  // comment is FIXTURE_COMMIT, so the wrapper uses its first 7 characters.
  it('strips a GitHub archive wrapper and keeps the folders inside it', async () => {
    const zip = makeZipball({ 'infra/Dockerfile': 'FROM node:18-alpine\n', '.github/workflows/ci.yml': ci }, `Dictadoor-obituario-${FIXTURE_COMMIT.slice(0, 7)}`);
    expect(await located(zip)).toEqual([
      'actions/checkout 3 @ .github/workflows/ci.yml:7',
      'nodejs 18 @ infra/Dockerfile:1',
      'ubuntu 22.04 @ .github/workflows/ci.yml:5',
    ]);
  });

  it('keeps a user-zipped project folder as part of the paths', async () => {
    expect(await located(makeZip({ 'my-project/infra/Dockerfile': 'FROM node:18\n' }))).toEqual(['nodejs 18 @ my-project/infra/Dockerfile:1']);
  });

  it('does not treat a non-commit comment as a GitHub archive', async () => {
    const zip = withComment(makeZip({ 'repo-main/Dockerfile': 'FROM node:18\n' }), 'made with my zip tool');
    expect(await located(zip)).toEqual(['nodejs 18 @ repo-main/Dockerfile:1']);
  });
});

describe('ZipFileReader – local git archive with one hyphenated folder (QA audit, finding 4)', () => {
  const http = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
  const clock = { now: () => new Date('2026-11-29T00:00:00Z') };
  // What `git archive --format=zip HEAD` writes for a repository whose only
  // top-level folder is infra-prod/: no prefix, the commit SHA as the comment.
  const localArchive = () => withComment(makeZip({ 'infra-prod/Dockerfile': 'FROM node:18-alpine\n' }), FIXTURE_COMMIT);
  const located = async (reader: ZipFileReader) =>
    (await scanRepo({ fileReader: reader, httpClient: http, clock })).findings.map(f => `${f.artifact.product} ${f.artifact.cycle} @ ${f.artifact.locations[0]?.file}:${f.artifact.locations[0]?.line}`);

  it('keeps infra-prod/Dockerfile by default', async () => {
    expect(await located(new ZipFileReader(localArchive()))).toEqual(['nodejs 18 @ infra-prod/Dockerfile:1']);
  });

  it('reports the folder as ambiguous so the caller can ask', () => {
    expect(new ZipFileReader(localArchive()).wrapper()).toEqual({ kind: 'ambiguous', root: 'infra-prod' });
  });

  it('keeps it when the user says the folder is part of the repository', async () => {
    expect(await located(new ZipFileReader(localArchive(), undefined, { wrapper: 'keep' }))).toEqual(['nodejs 18 @ infra-prod/Dockerfile:1']);
  });

  it('strips it only when the user says it is a GitHub download folder', async () => {
    expect(await located(new ZipFileReader(localArchive(), undefined, { wrapper: 'github' }))).toEqual(['nodejs 18 @ Dockerfile:1']);
  });

  it('keeps even a SHA-suffixed GitHub wrapper when the user chose keep', async () => {
    const zip = makeZipball({ 'Dockerfile': 'FROM node:18\n' });
    expect((await new ZipFileReader(zip, undefined, { wrapper: 'keep' }).list()).map(f => f.path)).toEqual(['octo-hello-abc1234/Dockerfile']);
  });
});

describe('classifyWrapper', () => {
  const sha = 'e445536022e2147dcaeee0b5d8317bbfe839d1af';
  it.each([
    // GitHub API zipball: "<owner>-<repo>-<sha7>"
    [['Dictadoor-obituario-e445536/a.txt'], sha, { kind: 'github', root: 'Dictadoor-obituario-e445536' }],
    // GitHub commit download: "<repo>-<sha40>"
    [[`obituario-${sha}/a.txt`], sha, { kind: 'github', root: `obituario-${sha}` }],
    // Branch download, or a local folder: cannot tell
    [['obituario-main/a.txt'], sha, { kind: 'ambiguous', root: 'obituario-main' }],
    [['infra-prod/Dockerfile'], sha, { kind: 'ambiguous', root: 'infra-prod' }],
    // A hex suffix that is not this commit
    [['Dictadoor-obituario-abc1234/a.txt'], sha, { kind: 'ambiguous', root: 'Dictadoor-obituario-abc1234' }],
    // No commit comment, no hyphen, dot-folder, several roots
    [['infra-prod/Dockerfile'], null, { kind: 'none' }],
    [['infra/Dockerfile'], sha, { kind: 'none' }],
    [['.github/workflows/ci.yml'], sha, { kind: 'none' }],
    [['a-b/x', 'c-d/y'], sha, { kind: 'none' }],
  ])('classifyWrapper(%j, %s) = %j', (paths, commit, expected) => {
    expect(classifyWrapper(paths, commit)).toEqual(expected);
  });
});

describe('gitArchiveCommit', () => {
  it('reads the commit ID from the ZIP comment, as GitHub writes it', () => {
    expect(gitArchiveCommit(makeZipball({ 'a.txt': '1' }))).toBe(FIXTURE_COMMIT);
  });

  it('returns null without a comment, with another comment, or for non-ZIP bytes', () => {
    expect(gitArchiveCommit(makeZip({ 'a.txt': '1' }))).toBeNull();
    expect(gitArchiveCommit(withComment(makeZip({ 'a.txt': '1' }), 'ABC1234ABC1234ABC1234ABC1234ABC1234ABC12'))).toBeNull();
    expect(gitArchiveCommit(withComment(makeZip({ 'a.txt': '1' }), `${FIXTURE_COMMIT}x`))).toBeNull();
    expect(gitArchiveCommit(new TextEncoder().encode('not a zip at all, just text'))).toBeNull();
    expect(gitArchiveCommit(new Uint8Array(5))).toBeNull();
  });

  it('ignores a signature-looking sequence that is not the real end record', () => {
    const zip = makeZip({ 'a.txt': '1' });
    const fake = new Uint8Array(zip.length + 30);
    fake.set(zip);
    // Trailing junk after the record: the comment length no longer ends at EOF.
    expect(gitArchiveCommit(fake)).toBeNull();
  });
});

describe('ZipFileReader – explicit GitHub zipball option', () => {
  it('strips the wrapper when the caller says the bytes are a GitHub zipball, even without a comment', async () => {
    const zip = makeZip({ 'octo-hello-abc1234/infra/Dockerfile': 'FROM node:18\n' });
    expect((await new ZipFileReader(zip, undefined, { wrapper: 'github' }).list()).map(f => f.path)).toEqual(['infra/Dockerfile']);
    expect((await new ZipFileReader(zip).list()).map(f => f.path)).toEqual(['octo-hello-abc1234/infra/Dockerfile']);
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
    // CHANGED from ['.nvmrc']: package-lock.json is now read for resolved npm versions.
    expect(files.map(f => f.path)).toEqual(['.nvmrc', 'package-lock.json']);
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
