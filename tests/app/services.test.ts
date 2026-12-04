/**
 * Obituario – browser readers (ZIP and folder) and the UI scan services.
 * Files are plain LocalFile objects; GitHub is a small in-memory fake.
 */

import { describe, expect, it } from 'vitest';
import { folderReader, zipReader } from '../../src/app/browserReaders.js';
import { createScanServices } from '../../src/app/scanService.js';
import { AmbiguousZipRootError, type LocalFile, type Phase } from '../../src/app/types.js';
import type { FetchLike } from '../../src/adapters/githubHttp.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../../src/core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../../src/core/githubUrl.js';
import type { HttpClient } from '../../src/core/ports.js';
import { FIXTURE_COMMIT, makeZip, makeZipball, withComment } from '../helpers/zip.js';

const enc = new TextEncoder();
const decoder = new TextDecoder();

function local(webkitRelativePath: string, text: string, size?: number): LocalFile & { reads: () => number } {
  const bytes = enc.encode(text);
  let reads = 0;
  return {
    name: webkitRelativePath.split('/').pop() ?? webkitRelativePath,
    webkitRelativePath,
    size: size ?? bytes.length,
    arrayBuffer: async () => {
      reads += 1;
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    reads: () => reads,
  };
}

function zipFile(name: string, data: Uint8Array, size = data.length): LocalFile & { reads: () => number } {
  let reads = 0;
  return {
    name,
    size,
    arrayBuffer: async () => {
      reads += 1;
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    },
    reads: () => reads,
  };
}

async function codeOf(promise: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof promise === 'function' ? promise() : promise);
    return 'no-error';
  } catch (error) {
    return error instanceof ArchiveError ? error.code : String(error);
  }
}

describe('zipReader', () => {
  it('reads an uploaded ZIP and strips a single root folder', async () => {
    const reader = await zipReader(zipFile('repo.zip', makeZipball({ '.nvmrc': '20\n' })));
    const [file] = await reader.list();
    expect(file?.path).toBe('.nvmrc');
    expect(decoder.decode(await file?.read())).toBe('20\n');
  });

  // QA audit, finding 4: a local `git archive` of a repository whose only folder
  // is infra-prod/ carries a commit comment, like a GitHub branch download.
  const localGitArchive = () => withComment(makeZip({ 'infra-prod/Dockerfile': 'FROM node:18-alpine\n' }), FIXTURE_COMMIT);

  it('asks about an ambiguous top-level folder instead of guessing', async () => {
    const error = await zipReader(zipFile('infra.zip', localGitArchive())).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AmbiguousZipRootError);
    expect((error as AmbiguousZipRootError).root).toBe('infra-prod');
  });

  it('keeps infra-prod/Dockerfile when the user says it is part of the repository', async () => {
    const reader = await zipReader(zipFile('infra.zip', localGitArchive()), undefined, 'keep');
    expect((await reader.list()).map(f => f.path)).toEqual(['infra-prod/Dockerfile']);
  });

  it('strips the folder when the user says it is GitHub’s download folder', async () => {
    const zip = makeZipball({ '.nvmrc': '20\n' }, 'obituario-main');
    const reader = await zipReader(zipFile('obituario-main.zip', zip), undefined, 'strip');
    expect((await reader.list()).map(f => f.path)).toEqual(['.nvmrc']);
  });

  it('passes the choice through the zip service and scans with it', async () => {
    const http: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
    const svc = createScanServices({ http, clock: { now: () => new Date('2026-11-30T00:00:00Z') } });
    const file = zipFile('infra.zip', localGitArchive());
    await expect(svc.zip(file, () => {})).rejects.toBeInstanceOf(AmbiguousZipRootError);
    const kept = await svc.zip(file, () => {}, 'keep');
    expect(kept.result.findings.map(f => `${f.artifact.locations[0]?.file}:${f.artifact.locations[0]?.line}`)).toEqual(['infra-prod/Dockerfile:1']);
  });

  it('refuses an oversize archive without reading it', async () => {
    const file = zipFile('big.zip', makeZip({ a: 'b' }), DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes + 1);
    expect(await codeOf(zipReader(file))).toBe('archive-too-large');
    expect(file.reads()).toBe(0);
  });
});

describe('folderReader', () => {
  it('makes paths relative to the picked folder and keeps only scannable files', async () => {
    const files = [
      local('repo/.nvmrc', '18\n'),
      local('repo/src/app.ts', 'export {};\n'),
      // CHANGED from 'repo/README.md': a root README is now read for documented requirements.
      local('repo/docs/README.md', '# hi'),
      local('repo/node_modules/x/package.json', '{}'),
      local('repo/package-lock.json', '{}'),
      local('repo/yarn.lock', ''),
    ];
    const { reader, name } = folderReader(files);
    expect(name).toBe('repo');
    // CHANGED from ['.nvmrc', 'src/app.ts']: package-lock.json is now read for resolved npm
    // versions. Other lockfiles (yarn.lock) are still dropped.
    expect((await reader.list()).map(f => f.path)).toEqual(['.nvmrc', 'package-lock.json', 'src/app.ts']);
  });

  it('keeps the new formats and project READMEs, at the root and in nested projects', async () => {
    const files = [
      local('shop/composer.json', '{}'),
      local('shop/README.md', '# shop'),
      local('shop/.php-version', '8.3\n'),
      local('shop/.tool-versions', 'php 8.3.1\n'),
      local('shop/api/composer.json', '{}'),
      local('shop/api/readme.md', '# api'),
      local('shop/assets/lib/README.md', '# lib'),
      local('shop/vendor/acme/composer.json', '{}'),
    ];
    const { reader } = folderReader(files);
    expect((await reader.list()).map(f => f.path)).toEqual([
      '.php-version', '.tool-versions', 'README.md', 'api/composer.json', 'api/readme.md', 'composer.json',
    ]);
  });

  it('reads files lazily: nothing is opened until the scanner asks', async () => {
    const nvmrc = local('repo/.nvmrc', '18\n');
    const readme = local('repo/README.md', '# hi');
    const { reader } = folderReader([nvmrc, readme]);
    expect(nvmrc.reads()).toBe(0);
    const [entry] = await reader.list();
    expect(decoder.decode(await entry?.read())).toBe('18\n');
    expect(nvmrc.reads()).toBe(1);
    expect(readme.reads()).toBe(0);
  });

  it('skips files over the per-file limit', async () => {
    const { reader } = folderReader([local('repo/big.ts', 'x', DEFAULT_ARCHIVE_LIMITS.maxFileBytes + 1), local('repo/ok.ts', 'x')]);
    expect((await reader.list()).map(f => f.path)).toEqual(['ok.ts']);
  });

  it('enforces the entry and total-size limits', async () => {
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxEntries: 2 };
    expect(await codeOf(() => folderReader([local('r/a.ts', ''), local('r/b.ts', ''), local('r/c.ts', '')], limits))).toBe('too-many-entries');
    const small = { ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 10 };
    expect(await codeOf(() => folderReader([local('r/a.ts', 'x'.repeat(6)), local('r/b.ts', 'y'.repeat(6))], small))).toBe('uncompressed-too-large');
  });

  it('rejects unsafe relative paths', async () => {
    expect(await codeOf(() => folderReader([local('repo/../../etc/passwd.ts', 'x')]))).toBe('unsafe-path');
  });

  it('accepts files picked without a folder path', async () => {
    const file: LocalFile = { name: 'go.mod', size: 10, arrayBuffer: async () => new ArrayBuffer(0) };
    const { reader, name } = folderReader([file]);
    expect(name).toBe('');
    expect((await reader.list()).map(f => f.path)).toEqual(['go.mod']);
  });
});

describe('createScanServices', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567';
  const clock = { now: () => new Date('2026-11-29T12:00:00Z') };
  const http: HttpClient = {
    get: async url => (url.endsWith('/api/nodejs/18.json')
      ? { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) }
      : { ok: false, status: 404, json: async () => null }),
  };

  function fakeGitHub(): { fetch: FetchLike; urls: string[] } {
    const urls: string[] = [];
    const json = (body: unknown) => new Response(JSON.stringify(body));
    const fetch: FetchLike = async url => {
      urls.push(url);
      if (url === 'https://api.github.com/repos/octo/hello') return json({ default_branch: 'main' });
      if (url === 'https://api.github.com/repos/octo/hello/commits/main') return json({ sha: SHA });
      if (url === `https://api.github.com/repos/octo/hello/git/trees/${SHA}?recursive=1`) {
        return json({ truncated: false, tree: [{ path: '.nvmrc', type: 'blob', mode: '100644', size: 3 }] });
      }
      if (url === `https://raw.githubusercontent.com/octo/hello/${SHA}/.nvmrc`) return new Response('18\n');
      return new Response('nope', { status: 404 });
    };
    return { fetch, urls };
  }

  it('scans a GitHub repository with the tree transport and reports the pinned commit', async () => {
    const { fetch, urls } = fakeGitHub();
    const phases: Phase[] = [];
    const outcome = await createScanServices({ fetch, http, clock }).github('https://github.com/octo/hello', p => phases.push(p));
    expect(phases).toEqual(['fetching', 'consulting']);
    // CHANGED (audit fix): the source records the requested ref (null = default branch) for shareable links.
    expect(outcome.source).toEqual({ kind: 'github', owner: 'octo', repo: 'hello', ref: null, commitSha: SHA, files: 1 });
    expect(outcome.result.findings[0]?.status).toBe('dead');
    expect(urls.some(u => u.includes('codeload'))).toBe(false);
  });

  it('rejects an invalid GitHub URL before any request', async () => {
    const { fetch, urls } = fakeGitHub();
    await expect(createScanServices({ fetch, http, clock }).github('https://gitlab.com/o/r', () => undefined)).rejects.toBeInstanceOf(
      InvalidGitHubUrlError,
    );
    expect(urls).toHaveLength(0);
  });

  it('scans an uploaded ZIP and a picked folder', async () => {
    const services = createScanServices({ http, clock });
    const zipPhases: Phase[] = [];
    const zip = await services.zip(zipFile('repo.zip', makeZipball({ '.nvmrc': '18\n' })), p => zipPhases.push(p));
    expect(zipPhases).toEqual(['reading', 'consulting']);
    expect(zip.source).toEqual({ kind: 'zip', name: 'repo.zip' });
    expect(zip.result.findings[0]?.artifact.locations[0]).toMatchObject({ file: '.nvmrc', line: 1 });

    const folder = await services.folder([local('mine/.nvmrc', '18\n')], () => undefined);
    expect(folder.source).toEqual({ kind: 'folder', name: 'mine' });
    expect(folder.result.summary.byStatus.dead).toBe(1);
  });

  it('runs the demo offline with the injected clock', async () => {
    const outcome = await createScanServices({ http: { get: async () => { throw new Error('no network in the demo'); } }, clock }).demo();
    expect(outcome.source.kind).toBe('demo');
    expect(outcome.result.summary.totalArtifacts).toBe(13);
  });

  it('defaults to the real fetch, HTTP client and clock', () => {
    expect(() => createScanServices()).not.toThrow();
  });
});
