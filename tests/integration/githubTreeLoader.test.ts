/**
 * Obituario – GitHubTreeLoader, the browser transport (FR-01).
 *
 * A fake GitHub answers from fixtures: the repository record, the commit, the
 * recursive tree and raw files keyed by "<sha>/<path>". Every request is
 * recorded, so ref pinning, request headers, credential hygiene and the
 * concurrency bound are asserted directly. No network.
 */

import { describe, expect, it } from 'vitest';
import { loadGitHubTree } from '../../src/adapters/GitHubTreeLoader.js';
import type { FetchLike } from '../../src/adapters/githubHttp.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../../src/core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../../src/core/githubUrl.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { Clock, HttpClient } from '../../src/core/ports.js';

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const OTHER_SHA = 'ffffffffffffffffffffffffffffffffffffffff';

interface TreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  size?: number;
  mode?: string;
}

interface FakeRepo {
  defaultBranch: string;
  /** Ref name → commit SHA. */
  refs: Record<string, string>;
  tree: TreeEntry[];
  truncated?: boolean;
  /** "<sha>/<path>" → file content. */
  files: Record<string, string>;
}

const enc = new TextEncoder();

function blob(path: string, content: string): TreeEntry {
  return { path, type: 'blob', mode: '100644', size: enc.encode(content).length };
}

const CONTENT: Record<string, string> = {
  '.nvmrc': '18.20.0\n',
  'go.mod': 'module example.com/app\n\ngo 1.21\n',
  'src/model.ts': 'export const model = "text-davinci-003";\n',
  'template.yaml': 'Resources:\n  Fn:\n    Properties:\n      Runtime: nodejs18.x\n',
  // CHANGED from 'README.md': a root README is now read for documented requirements;
  // a README in a folder without composer.json is still never fetched.
  'docs/README.md': '# not scanned\n',
  'docs/logo.png': 'PNG-BYTES',
  'node_modules/dep/index.js': 'module.exports = {};',
  // CHANGED from package-lock.json, which is now read for resolved npm versions; yarn.lock is still never fetched.
  'yarn.lock': '# yarn lockfile v1\n',
};

function standardRepo(): FakeRepo {
  const files: Record<string, string> = {};
  for (const [path, text] of Object.entries(CONTENT)) files[`${SHA}/${path}`] = text;
  return {
    defaultBranch: 'main',
    refs: { main: SHA, 'feature/x': SHA, 'v1.2.3': SHA },
    tree: [
      { path: 'src', type: 'tree', mode: '040000' },
      ...Object.entries(CONTENT).map(([path, text]) => blob(path, text)),
      { path: 'vendor-lib', type: 'commit', mode: '160000' },
      { path: 'link.ts', type: 'blob', mode: '120000', size: 6 },
    ],
    files,
  };
}

interface Recorded {
  url: string;
  init: RequestInit;
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, ...init });
}

/** Builds a fake GitHub. Override `respond` to inject failures for specific URLs. */
function fakeGitHub(
  repo: FakeRepo,
  respond?: (url: string) => Response | Promise<Response> | undefined,
): { fetch: FetchLike; calls: Recorded[]; maxInFlight: () => number } {
  const calls: Recorded[] = [];
  let inFlight = 0;
  let peak = 0;
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    try {
      await new Promise(resolve => setTimeout(resolve, 1));
      const override = respond?.(url);
      if (override !== undefined) return await override;

      const api = url.match(/^https:\/\/api\.github\.com\/repos\/octo\/hello(\/.*)?$/);
      if (api) {
        const rest = api[1] ?? '';
        if (rest === '') return json({ default_branch: repo.defaultBranch });
        const commit = rest.match(/^\/commits\/(.+)$/);
        if (commit) {
          const sha = repo.refs[decodeURIComponent(commit[1] ?? '')];
          return sha === undefined ? json({ message: 'No commit found' }, { status: 404 }) : json({ sha });
        }
        const tree = rest.match(/^\/git\/trees\/([0-9a-f]{40})\?recursive=1$/);
        if (tree) return json({ sha: tree[1], tree: repo.tree, truncated: repo.truncated ?? false });
      }
      const raw = url.match(/^https:\/\/raw\.githubusercontent\.com\/octo\/hello\/(.+)$/);
      if (raw) {
        const key = (raw[1] ?? '').split('/').map(decodeURIComponent).join('/');
        const content = repo.files[key];
        return content === undefined ? new Response('404: Not Found', { status: 404 }) : new Response(content);
      }
      return new Response('unexpected', { status: 500 });
    } finally {
      inFlight -= 1;
    }
  };
  return { fetch, calls, maxInFlight: () => peak };
}

async function failureOf(promise: Promise<unknown>): Promise<ArchiveError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ArchiveError) return error;
    throw error;
  }
  throw new Error('expected the promise to reject with ArchiveError');
}

const rawCalls = (calls: Recorded[]) => calls.filter(c => c.url.startsWith('https://raw.githubusercontent.com/'));
const apiCalls = (calls: Recorded[]) => calls.filter(c => c.url.startsWith('https://api.github.com/'));

describe('loadGitHubTree – ref resolution and pinning', () => {
  it('resolves the default branch to a commit SHA, then reads tree and files at that SHA', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });

    expect(loaded.commitSha).toBe(SHA);
    expect(apiCalls(calls).map(c => c.url)).toEqual([
      'https://api.github.com/repos/octo/hello',
      'https://api.github.com/repos/octo/hello/commits/main',
      `https://api.github.com/repos/octo/hello/git/trees/${SHA}?recursive=1`,
    ]);
    const raw = rawCalls(calls).map(c => c.url);
    expect(raw.length).toBeGreaterThan(0);
    expect(raw.every(u => u.startsWith(`https://raw.githubusercontent.com/octo/hello/${SHA}/`))).toBe(true);
  });

  it('resolves a named ref without asking for the default branch', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    await loadGitHubTree('https://github.com/octo/hello/tree/feature/x', { fetch });
    expect(apiCalls(calls).map(c => c.url)).toEqual([
      'https://api.github.com/repos/octo/hello/commits/feature/x',
      `https://api.github.com/repos/octo/hello/git/trees/${SHA}?recursive=1`,
    ]);
  });

  it('uses a full commit SHA directly with no resolution request', async () => {
    const repo = standardRepo();
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree({ owner: 'octo', repo: 'hello', ref: SHA }, { fetch });
    expect(loaded.commitSha).toBe(SHA);
    expect(apiCalls(calls).map(c => c.url)).toEqual([
      `https://api.github.com/repos/octo/hello/git/trees/${SHA}?recursive=1`,
    ]);
  });

  it('never reads a file from a branch name, so a push mid-scan cannot mix commits', async () => {
    const repo = standardRepo();
    // If anything requested the branch path instead of the SHA, it would get this newer content.
    for (const path of Object.keys(CONTENT)) repo.files[`main/${path}`] = 'MOVED ON';
    repo.files[`${OTHER_SHA}/.nvmrc`] = 'WRONG COMMIT';
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const files = await loaded.reader.list();
    const nvmrc = files.find(f => f.path === '.nvmrc');
    expect(new TextDecoder().decode(await nvmrc?.read())).toBe('18.20.0\n');
    expect(rawCalls(calls).some(c => c.url.includes('/main/'))).toBe(false);
  });

  it('maps an unknown ref to not-found', async () => {
    const { fetch } = fakeGitHub(standardRepo());
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello/tree/missing', { fetch }));
    expect(error.code).toBe('not-found');
  });

  it('rejects a commit answer whose sha is not a 40-hex commit id', async () => {
    const { fetch } = fakeGitHub(standardRepo(), url =>
      url.endsWith('/commits/main') ? json({ sha: 'main' }) : undefined,
    );
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('invalid-response');
  });

  it('rejects a repository answer without a default branch', async () => {
    const { fetch } = fakeGitHub(standardRepo(), url =>
      url === 'https://api.github.com/repos/octo/hello' ? json({ name: 'hello' }) : undefined,
    );
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('invalid-response');
  });

  it('rejects invalid JSON from the API', async () => {
    const { fetch } = fakeGitHub(standardRepo(), url =>
      url.includes('/git/trees/') ? new Response('<html>not json</html>') : undefined,
    );
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('invalid-response');
  });

  it('rejects a bad URL before any request is made', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    await expect(loadGitHubTree('https://ghp_SECRET@github.com/octo/hello', { fetch })).rejects.toBeInstanceOf(
      InvalidGitHubUrlError,
    );
    expect(calls).toHaveLength(0);
  });
});

describe('loadGitHubTree – file selection and paths', () => {
  it('downloads only scannable, non-excluded blobs and keeps repo-relative paths', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const paths = (await loaded.reader.list()).map(f => f.path);

    expect(paths).toEqual(['.nvmrc', 'go.mod', 'src/model.ts', 'template.yaml']);
    expect(loaded.files).toBe(4);
    // A README outside the root and project folders, images, node_modules, lockfiles, submodules, directories and symlinks are never fetched.
    const fetched = rawCalls(calls).map(c => c.url.slice(c.url.indexOf(SHA) + SHA.length + 1));
    expect(fetched.sort()).toEqual(paths);
  });

  it('fetches package-lock.json beside package.json, and still skips other lockfiles', async () => {
    const repo = standardRepo();
    for (const [path, text] of [['package.json', '{}'], ['package-lock.json', '{"lockfileVersion":3}'], ['app/package-lock.json', '{}'], ['pnpm-lock.yaml', 'x']]) {
      repo.tree.push(blob(path as string, text as string));
      repo.files[`${SHA}/${path}`] = text as string;
    }
    const { fetch, calls } = fakeGitHub(repo);
    await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const fetched = rawCalls(calls).map(c => c.url.slice(c.url.indexOf(SHA) + SHA.length + 1));
    expect(fetched).toEqual(expect.arrayContaining(['package.json', 'package-lock.json', 'app/package-lock.json']));
    expect(fetched.some(f => f.endsWith('pnpm-lock.yaml') || f.endsWith('yarn.lock'))).toBe(false);
  });

  it('reports the real byte count and returns file content through read()', async () => {
    const { fetch } = fakeGitHub(standardRepo());
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const files = await loaded.reader.list();
    const expected = ['.nvmrc', 'go.mod', 'src/model.ts', 'template.yaml']
      .map(p => enc.encode(CONTENT[p] as string).length)
      .reduce((a, b) => a + b, 0);
    expect(loaded.bytes).toBe(expected);
    const go = files.find(f => f.path === 'go.mod');
    expect(go?.size).toBe(enc.encode(CONTENT['go.mod'] as string).length);
    expect(new TextDecoder().decode(await go?.read())).toBe(CONTENT['go.mod']);
  });

  it('percent-encodes path segments in raw URLs and maps them back exactly', async () => {
    const repo = standardRepo();
    const path = 'infra/my app/serverless.yml';
    repo.tree.push(blob(path, 'provider:\n  runtime: python3.12\n'));
    repo.files[`${SHA}/${path}`] = 'provider:\n  runtime: python3.12\n';
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    expect(rawCalls(calls).some(c => c.url.endsWith('/infra/my%20app/serverless.yml'))).toBe(true);
    expect((await loaded.reader.list()).map(f => f.path)).toContain(path);
  });

  it('downloads compose.yaml, compose.yml and a flagged Dockerfile, and the scan finds their images (QA audit)', async () => {
    const repo = standardRepo();
    const added: Record<string, string> = {
      'compose.yaml': 'services:\n  web:\n    image: "node:18.20.8-alpine" # pinned\n',
      'deploy/compose.yml': "services:\n  db:\n    image: 'postgres:16'\n",
      'Dockerfile': '# build\nFROM --platform=$BUILDPLATFORM node:18-alpine AS app-base\n',
    };
    for (const [path, text] of Object.entries(added)) {
      repo.tree.push(blob(path, text));
      repo.files[`${SHA}/${path}`] = text;
    }
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    for (const path of Object.keys(added)) {
      expect(rawCalls(calls).some(c => c.url === `https://raw.githubusercontent.com/octo/hello/${SHA}/${path}`), path).toBe(true);
    }
    const http: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => null }) };
    const clock: Clock = { now: () => new Date('2026-11-30T00:00:00Z') };
    const result = await scanRepo({ fileReader: loaded.reader, httpClient: http, clock });
    const docker = result.findings
      .filter(f => f.artifact.ecosystem === 'docker')
      .flatMap(f => f.artifact.locations.map(l => `${f.artifact.product} ${f.artifact.cycle} @ ${l.file}:${l.line}`))
      .sort();
    expect(docker).toEqual(['nodejs 18 @ Dockerfile:2', 'nodejs 18 @ compose.yaml:3', 'postgresql 16 @ deploy/compose.yml:3']);
  });

  it('returns an empty reader for a repository with no scannable files', async () => {
    const repo = standardRepo();
    // CHANGED from 'README.md', which is now read at the root (documented requirements).
    repo.tree = [blob('docs/README.md', '# hi\n')];
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    expect(await loaded.reader.list()).toEqual([]);
    expect(rawCalls(calls)).toHaveLength(0);
  });
});

describe('loadGitHubTree – browser request hygiene', () => {
  it('sends simple CORS requests: API calls carry only Accept, raw calls carry no headers', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    await loadGitHubTree('https://github.com/octo/hello', { fetch });
    for (const call of calls) {
      expect(call.init.method).toBe('GET');
      expect(call.init.credentials).toBe('omit');
      expect(call.init.referrerPolicy).toBe('no-referrer');
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
      const headers = call.init.headers as Record<string, string>;
      const expected = call.url.startsWith('https://api.github.com/') ? ['Accept'] : [];
      expect(Object.keys(headers)).toEqual(expected);
    }
  });

  it('contacts only api.github.com and raw.githubusercontent.com, never codeload', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const hosts = new Set(calls.map(c => new URL(c.url).hostname));
    expect([...hosts].sort()).toEqual(['api.github.com', 'raw.githubusercontent.com']);
  });

  it('never sends Authorization or cookies', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    await loadGitHubTree('https://github.com/octo/hello', { fetch });
    for (const call of calls) {
      const names = Object.keys(call.init.headers as Record<string, string>).map(n => n.toLowerCase());
      expect(names).not.toContain('authorization');
      expect(names).not.toContain('cookie');
    }
  });
});

describe('loadGitHubTree – limits', () => {
  it('rejects a truncated tree instead of scanning part of the repository', async () => {
    const repo = standardRepo();
    repo.truncated = true;
    const { fetch, calls } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('tree-truncated');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it('rejects more tree entries than maxEntries before fetching any file', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxEntries: 3 };
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('too-many-entries');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it('rejects a declared total size over the limit before fetching any file', async () => {
    const repo = standardRepo();
    repo.tree.push({ path: 'data/huge.bin', type: 'blob', mode: '100644', size: 200 * 1024 * 1024 });
    const { fetch, calls } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('uncompressed-too-large');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it('skips a file declared over the per-file limit and never downloads it', async () => {
    const repo = standardRepo();
    repo.tree.push({ path: 'big.ts', type: 'blob', mode: '100644', size: DEFAULT_ARCHIVE_LIMITS.maxFileBytes + 1 });
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    expect((await loaded.reader.list()).map(f => f.path)).not.toContain('big.ts');
    expect(rawCalls(calls).some(c => c.url.endsWith('/big.ts'))).toBe(false);
  });

  it('fails when a raw file is larger than its per-file cap, even if the tree understated it', async () => {
    const repo = standardRepo();
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxFileBytes: 64 };
    repo.files[`${SHA}/go.mod`] = 'x'.repeat(65);
    const { fetch } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('archive-too-large');
  });

  it('fails when downloaded content exceeds the total limit', async () => {
    // Honest declared sizes (30 + 30) over a 50-byte total: rejected from the
    // tree metadata before any content is downloaded or held in memory.
    const repo = standardRepo();
    repo.tree = [blob('a.ts', 'x'.repeat(30)), blob('b.ts', 'y'.repeat(30))];
    repo.files[`${SHA}/a.ts`] = 'x'.repeat(30);
    repo.files[`${SHA}/b.ts`] = 'y'.repeat(30);
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 50 };
    const { fetch, calls } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('uncompressed-too-large');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it('rejects a raw response larger than its tree-declared size, before the total limit is reached', async () => {
    // Regression: the tree declares 1 byte per file but raw serves 30. Each body
    // is capped at its declared size while reading, so this fails at the first
    // file instead of being stored and summed afterwards.
    const repo = standardRepo();
    repo.tree = [blob('a.ts', 'x'), blob('b.ts', 'y')];
    repo.files[`${SHA}/a.ts`] = 'x'.repeat(30);
    repo.files[`${SHA}/b.ts`] = 'y'.repeat(30);
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 50 };
    const { fetch } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('archive-too-large');
    expect(error.message).toContain('larger than the repository listing declared');
  });

  it('rejects an oversize raw body that is well under maxFileBytes', async () => {
    // The tree says go.mod is small; raw sends far more, yet still under the
    // 1 MiB per-file limit. Only the per-entry declared cap can catch this.
    const repo = standardRepo();
    repo.files[`${SHA}/go.mod`] = `${CONTENT['go.mod'] as string}${'// padding\n'.repeat(500)}`;
    expect(enc.encode(repo.files[`${SHA}/go.mod`] as string).length).toBeLessThan(DEFAULT_ARCHIVE_LIMITS.maxFileBytes);
    const { fetch } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('archive-too-large');
  });

  /**
   * CHANGED after the real-browser check (Phase C): this test used to assert an
   * early rejection when Content-Length exceeded the tree-declared size. That
   * is wrong for raw.githubusercontent.com, which gzips text: measured on
   * 2026-11-29, the 8-byte tests/fixtures/sample-repo/.nvmrc arrives with
   * `Content-Encoding: gzip` and `Content-Length: 28`, and the browser scan of a
   * real repository failed on such files. Content-Length is now ignored for raw
   * files and the cap is enforced on decoded bytes while streaming.
   */
  it('accepts a small gzip-served file whose Content-Length exceeds its decoded size (measured case)', async () => {
    const repo = standardRepo();
    const { fetch } = fakeGitHub(repo, url =>
      url.endsWith('/.nvmrc')
        ? new Response(CONTENT['.nvmrc'], { status: 200, headers: { 'content-length': '28', 'content-encoding': 'gzip' } })
        : undefined,
    );
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const nvmrc = (await loaded.reader.list()).find(f => f.path === '.nvmrc');
    expect(new TextDecoder().decode(await nvmrc?.read())).toBe(CONTENT['.nvmrc']);
  });

  it('still rejects decoded content above the declared size, whatever Content-Length says', async () => {
    let pulls = 0;
    const declared = enc.encode(CONTENT['go.mod'] as string).length;
    const { fetch } = fakeGitHub(standardRepo(), url => {
      if (!url.endsWith('/go.mod')) return undefined;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          controller.enqueue(enc.encode('x'.repeat(16)));
        },
      });
      // A small, plausible-looking Content-Length must not hide an oversize body.
      return new Response(body, { status: 200, headers: { 'content-length': '5' } });
    });
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('archive-too-large');
    expect(pulls).toBeLessThanOrEqual(Math.ceil(declared / 16) + 2);
  });

  it('stops reading an endless raw body at the first chunk past the declared size', async () => {
    // No Content-Length: the cap must be enforced while streaming. The body
    // would never end on its own; it must be cancelled after a few chunks.
    const declared = enc.encode(CONTENT['go.mod'] as string).length;
    let pulls = 0;
    let cancelled = false;
    const { fetch } = fakeGitHub(standardRepo(), url => {
      if (!url.endsWith('/go.mod')) return undefined;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          controller.enqueue(enc.encode('x'.repeat(16)));
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(body, { status: 200 });
    });
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('archive-too-large');
    expect(cancelled).toBe(true);
    // 16-byte chunks: at most ceil(declared / 16) + 1 chunks read, plus one prefetch.
    expect(pulls).toBeLessThanOrEqual(Math.ceil(declared / 16) + 2);
  });

  it('accepts a raw body exactly at its tree-declared size', async () => {
    const { fetch } = fakeGitHub(standardRepo());
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const go = (await loaded.reader.list()).find(f => f.path === 'go.mod');
    expect(go?.size).toBe(enc.encode(CONTENT['go.mod'] as string).length);
  });

  it('rejects more eligible files than maxFiles before fetching any', async () => {
    const { fetch, calls } = fakeGitHub(standardRepo());
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, maxFiles: 3 }));
    expect(error.code).toBe('too-many-entries');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it('caps the API response size', async () => {
    const { fetch } = fakeGitHub(standardRepo());
    const error = await failureOf(
      loadGitHubTree('https://github.com/octo/hello', { fetch, maxMetadataBytes: 10 }),
    );
    expect(error.code).toBe('archive-too-large');
  });

  it.each([
    ['parent traversal', '../evil.ts'],
    ['absolute path', '/etc/evil.ts'],
  ])('rejects an unsafe tree path: %s', async (_label, path) => {
    const repo = standardRepo();
    repo.tree.push(blob(path, 'x'));
    const { fetch, calls } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('unsafe-path');
    expect(rawCalls(calls)).toHaveLength(0);
  });

  it.each([
    ['tree is not an array', { truncated: false, tree: 'nope' }],
    ['entry without a path', { truncated: false, tree: [{ type: 'blob', size: 1 }] }],
    ['blob without a size', { truncated: false, tree: [{ path: 'a.ts', type: 'blob' }] }],
    ['negative size', { truncated: false, tree: [{ path: 'a.ts', type: 'blob', size: -1 }] }],
  ])('rejects a malformed tree: %s', async (_label, body) => {
    const { fetch } = fakeGitHub(standardRepo(), url => (url.includes('/git/trees/') ? json(body) : undefined));
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('invalid-response');
  });
});

describe('loadGitHubTree – concurrency', () => {
  function manyFiles(count: number): FakeRepo {
    const repo = standardRepo();
    repo.tree = [];
    for (let i = 0; i < count; i += 1) {
      const path = `src/f${String(i).padStart(3, '0')}.ts`;
      repo.tree.push(blob(path, `// ${i}\n`));
      repo.files[`${SHA}/${path}`] = `// ${i}\n`;
    }
    return repo;
  }

  it('never runs more than the configured number of downloads at once', async () => {
    const { fetch, calls, maxInFlight } = fakeGitHub(manyFiles(40));
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch, concurrency: 3 });
    expect(loaded.files).toBe(40);
    expect(rawCalls(calls)).toHaveLength(40);
    expect(maxInFlight()).toBeLessThanOrEqual(3);
    expect(maxInFlight()).toBeGreaterThan(1);
  });

  it('falls back to the default concurrency for a non-finite value instead of running no workers', async () => {
    const { fetch, maxInFlight } = fakeGitHub(manyFiles(20));
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch, concurrency: Number.NaN });
    expect(loaded.files).toBe(20);
    expect(maxInFlight()).toBeLessThanOrEqual(6);
  });

  it('clamps an out-of-range concurrency to a safe value', async () => {
    const low = fakeGitHub(manyFiles(10));
    await loadGitHubTree('https://github.com/octo/hello', { fetch: low.fetch, concurrency: 0 });
    expect(low.maxInFlight()).toBe(1);

    const high = fakeGitHub(manyFiles(40));
    await loadGitHubTree('https://github.com/octo/hello', { fetch: high.fetch, concurrency: 1000 });
    expect(high.maxInFlight()).toBeLessThanOrEqual(16);
  });

  it('stops scheduling new downloads after the first failure', async () => {
    const repo = manyFiles(40);
    const { fetch, calls } = fakeGitHub(repo, url =>
      url.endsWith('/src/f002.ts') ? new Response('boom', { status: 500 }) : undefined,
    );
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch, concurrency: 2 }));
    expect(error.code).toBe('http-error');
    expect(rawCalls(calls).length).toBeLessThan(40);
  });
});

describe('loadGitHubTree – errors, timeouts and credential hygiene', () => {
  it('maps an API rate limit to rate-limited with the reset time', async () => {
    const reset = 1_900_000_000;
    const { fetch } = fakeGitHub(standardRepo(), url =>
      url === 'https://api.github.com/repos/octo/hello'
        ? new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } })
        : undefined,
    );
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('rate-limited');
    expect(error.resetAt).toBe(new Date(reset * 1000).toISOString());
  });

  it('maps a missing raw file to not-found', async () => {
    const repo = standardRepo();
    delete repo.files[`${SHA}/go.mod`];
    const { fetch } = fakeGitHub(repo);
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('not-found');
  });

  it('times out a single stalled request and aborts it', async () => {
    let aborted = false;
    const { fetch } = fakeGitHub(standardRepo(), url =>
      url.endsWith('/go.mod')
        ? new Promise<Response>(() => {/* never resolves */})
        : undefined,
    );
    const watching: FetchLike = (url, init) => {
      init.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      return url.endsWith('/go.mod')
        ? new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
        : fetch(url, init);
    };
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch: watching, timeoutMs: 30 }));
    expect(error.code).toBe('timeout');
    expect(aborted).toBe(true);
  });

  it('maps a rejected fetch to a network error without leaking its text', async () => {
    const { fetch } = fakeGitHub(standardRepo(), url => {
      if (url.endsWith('/go.mod')) throw new Error(`failed ${url} token=ghp_SECRET_TOKEN`);
      return undefined;
    });
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('network');
    expect(error.message).not.toContain('ghp_SECRET_TOKEN');
    expect(error.message).not.toContain('raw.githubusercontent.com');
  });

  it('maps an interrupted raw body to a network error', async () => {
    const { fetch } = fakeGitHub(standardRepo(), url => {
      if (!url.endsWith('/go.mod')) return undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new Error('socket reset ghp_SECRET_TOKEN'));
        },
      });
      return new Response(stream, { status: 200 });
    });
    const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('network');
    expect(error.message).not.toContain('ghp_SECRET_TOKEN');
  });

  it('never puts URLs, file paths or bodies in any error message', async () => {
    const cases: Array<(url: string) => Response | undefined> = [
      url => (url.endsWith('/commits/main') ? new Response('SECRET-BODY', { status: 404 }) : undefined),
      url => (url.includes('/git/trees/') ? new Response('SECRET-BODY', { status: 500 }) : undefined),
      url => (url.endsWith('/src/model.ts') ? new Response('SECRET-BODY', { status: 404 }) : undefined),
    ];
    for (const respond of cases) {
      const { fetch } = fakeGitHub(standardRepo(), respond);
      const error = await failureOf(loadGitHubTree('https://github.com/octo/hello', { fetch }));
      expect(error.message).not.toContain('SECRET-BODY');
      expect(error.message).not.toContain('githubusercontent');
      expect(error.message).not.toContain('api.github.com');
      expect(error.message).not.toContain('src/model.ts');
      expect(error.message).not.toContain(SHA);
    }
  });
});

describe('loadGitHubTree – end to end with scanRepo', () => {
  const clock: Clock = { now: () => new Date('2026-11-01T00:00:00Z') };
  const http: HttpClient = {
    get: async (url: string) => {
      if (url.includes('/nodejs/18.json')) {
        return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) };
      }
      if (url.includes('/aws-lambda/nodejs18.x.json')) {
        return { ok: true, status: 200, json: async () => ({ eol: '2025-09-30', support: '2025-09-30' }) };
      }
      return { ok: false, status: 404, json: async () => null };
    },
  };

  it('scans a repository fetched through the tree transport with exact file:line and citations', async () => {
    const { fetch } = fakeGitHub(standardRepo());
    const { reader } = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const result = await scanRepo({ fileReader: reader, httpClient: http, clock });

    const at = (product: string) =>
      result.findings.find(f => f.artifact.product === product)?.artifact.locations.map(l => `${l.file}:${l.line}`);

    expect(at('nodejs')).toEqual(['.nvmrc:1']);
    expect(at('go')).toEqual(['go.mod:3']);
    expect(at('openai')).toEqual(['src/model.ts:1']);
    expect(at('aws-lambda')).toEqual(['template.yaml:4']);

    const lambda = result.findings.find(f => f.artifact.product === 'aws-lambda');
    expect(lambda?.status).toBe('dead');
    expect(lambda?.eolInfo.sourceUrl).toBe('https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html');
    expect(result.findings.find(f => f.artifact.product === 'openai')?.status).toBe('dead');
  });
});

describe('loadGitHubTree – PHP, version files and project READMEs', () => {
  it('fetches composer.json, .php-version, .tool-versions and only project READMEs, then reports their evidence', async () => {
    const files: Record<string, string> = {
      'composer.json': '{\n  "require": {\n    "php": ">=8.0"\n  }\n}\n',
      'README.md': '## Requisitos\n- PHP 8.0 o superior\n- MySQL 5.7+\n',
      '.php-version': '8.3.14\n',
      'tools/.tool-versions': 'nodejs 18.20.4\n',
      'admin/composer.json': '{"config":{"platform":{"php":"8.1.2"}}}',
      'admin/README.md': 'Requires MariaDB 10.6 or later.\n',
      'assets/lib/README.md': 'Requires PHP 5.3.\n',
      'vendor/acme/README.md': 'Requires PHP 5.3.\n',
    };
    const repo: FakeRepo = {
      defaultBranch: 'main',
      refs: { main: SHA },
      tree: Object.entries(files).map(([path, text]) => blob(path, text)),
      files: Object.fromEntries(Object.entries(files).map(([path, text]) => [`${SHA}/${path}`, text])),
    };
    const { fetch, calls } = fakeGitHub(repo);
    const loaded = await loadGitHubTree('https://github.com/octo/hello', { fetch });
    const fetched = rawCalls(calls).map(c => c.url.slice(c.url.indexOf(SHA) + SHA.length + 1)).sort();
    expect(fetched).toEqual(['.php-version', 'README.md', 'admin/README.md', 'admin/composer.json', 'composer.json', 'tools/.tool-versions']);

    const http: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
    const clock: Clock = { now: () => new Date('2026-12-03T00:00:00Z') };
    const result = await scanRepo({ fileReader: loaded.reader, httpClient: http, clock });
    const at = (locations: Array<{ file: string; line: number; evidence?: string }>) =>
      locations.map(l => `${l.file}:${l.line}:${l.evidence ?? 'version'}`);
    expect(result.findings.map(f => [f.artifact.product, f.artifact.cycle, at(f.artifact.locations)])).toEqual([
      ['php', '8.3', ['.php-version:1:version']],
      ['php', '8.1', ['admin/composer.json:1:platform']],
      ['nodejs', '18', ['tools/.tool-versions:1:version']],
    ]);
    expect(result.requirements.map(r => [r.product, r.constraint, at(r.locations)])).toEqual([
      ['mariadb', '>=10.6', ['admin/README.md:1:documented']],
      ['mysql', '>=5.7', ['README.md:3:documented']],
      ['php', '>=8.0', ['composer.json:3:requirement', 'README.md:2:documented']],
    ]);
  });
});