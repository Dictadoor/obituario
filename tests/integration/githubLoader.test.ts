/**
 * Obituario – GitHubArchiveLoader (FR-01) integration tests.
 *
 * No network: a recording fake `fetch` returns real Response objects built
 * from in-memory ZIP fixtures. Covers the browser/CORS request shape, error
 * mapping, download caps, credential hygiene, and an end-to-end scan.
 */

import { describe, it, expect } from 'vitest';
import {
  buildZipballUrl,
  loadGitHubArchive,
  type FetchLike,
} from '../../src/adapters/GitHubArchiveLoader.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../../src/core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../../src/core/githubUrl.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { Clock, HttpClient } from '../../src/core/ports.js';
import { makeZipball } from '../helpers/zip.js';

interface Call {
  url: string;
  init: RequestInit;
}

function recordingFetch(respond: (call: Call) => Promise<Response> | Response): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return respond(call);
  };
  return { fetch, calls };
}

function zipResponse(zip: Uint8Array, headers: Record<string, string> = {}): Response {
  return new Response(zip as BodyInit, { status: 200, headers });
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

const FIXTURE = makeZipball({
  '.nvmrc': '18.20.0\n',
  'go.mod': 'module example.com/app\n\ngo 1.21\n',
  'node_modules/dep/index.js': 'module.exports = {};',
  'package-lock.json': '{"lockfileVersion":3}',
});

describe('buildZipballUrl', () => {
  it('uses the default branch when there is no ref', () => {
    expect(buildZipballUrl({ owner: 'octo', repo: 'hello', ref: null })).toBe(
      'https://api.github.com/repos/octo/hello/zipball',
    );
  });

  it('appends a ref and keeps its slashes', () => {
    expect(buildZipballUrl({ owner: 'octo', repo: 'hello', ref: 'feature/x-y' })).toBe(
      'https://api.github.com/repos/octo/hello/zipball/feature/x-y',
    );
  });

  it('percent-encodes characters that are special in a URL path', () => {
    expect(buildZipballUrl({ owner: 'octo', repo: 'hello', ref: 'v1.0+build' })).toBe(
      'https://api.github.com/repos/octo/hello/zipball/v1.0%2Bbuild',
    );
  });
});

describe('loadGitHubArchive – request shape (browser CORS and credentials)', () => {
  it('sends one simple GET with only an Accept header, no credentials, no referrer', async () => {
    const { fetch, calls } = recordingFetch(() => zipResponse(FIXTURE));
    await loadGitHubArchive('https://github.com/octo/hello', { fetch });

    expect(calls).toHaveLength(1);
    const { url, init } = calls[0] as Call;
    expect(url).toBe('https://api.github.com/repos/octo/hello/zipball');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('follow');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(init.signal).toBeInstanceOf(AbortSignal);

    // A single CORS-safelisted header means no preflight request in a browser.
    const headers = init.headers as Record<string, string>;
    expect(Object.keys(headers)).toEqual(['Accept']);
    expect(headers['Accept']).toBe('application/vnd.github+json');
  });

  it('never sends an Authorization header or cookie', async () => {
    const { fetch, calls } = recordingFetch(() => zipResponse(FIXTURE));
    await loadGitHubArchive('https://github.com/octo/hello', { fetch });
    const names = Object.keys((calls[0] as Call).init.headers as Record<string, string>).map(n => n.toLowerCase());
    expect(names).not.toContain('authorization');
    expect(names).not.toContain('cookie');
  });

  it('requests the parsed ref when the URL names a branch', async () => {
    const { fetch, calls } = recordingFetch(() => zipResponse(FIXTURE));
    const loaded = await loadGitHubArchive('https://github.com/octo/hello/tree/feature/x', { fetch });
    expect((calls[0] as Call).url).toBe('https://api.github.com/repos/octo/hello/zipball/feature/x');
    expect(loaded.repo).toEqual({ owner: 'octo', repo: 'hello', ref: 'feature/x' });
  });

  it('accepts an already parsed reference', async () => {
    const { fetch, calls } = recordingFetch(() => zipResponse(FIXTURE));
    await loadGitHubArchive({ owner: 'octo', repo: 'hello', ref: null }, { fetch });
    expect(calls).toHaveLength(1);
  });

  it('rejects a bad URL before any request is made', async () => {
    const { fetch, calls } = recordingFetch(() => zipResponse(FIXTURE));
    await expect(loadGitHubArchive('https://evil.example/octo/hello', { fetch })).rejects.toBeInstanceOf(
      InvalidGitHubUrlError,
    );
    await expect(loadGitHubArchive('https://ghp_SECRET@github.com/octo/hello', { fetch })).rejects.toBeInstanceOf(
      InvalidGitHubUrlError,
    );
    expect(calls).toHaveLength(0);
  });
});

describe('loadGitHubArchive – result', () => {
  it('returns a reader over the repository files with the zipball root stripped', async () => {
    const { fetch } = recordingFetch(() => zipResponse(FIXTURE));
    const loaded = await loadGitHubArchive('https://github.com/octo/hello', { fetch });
    expect(loaded.bytes).toBe(FIXTURE.length);
    const files = await loaded.reader.list();
    // CHANGED from ['.nvmrc', 'go.mod']: package-lock.json is now read for resolved npm versions.
    expect(files.map(f => f.path)).toEqual(['.nvmrc', 'go.mod', 'package-lock.json']);
  });

  it('works when the response has no stream body', async () => {
    const response = {
      ok: true,
      status: 200,
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => FIXTURE.buffer.slice(FIXTURE.byteOffset, FIXTURE.byteOffset + FIXTURE.byteLength),
    } as unknown as Response;
    const { fetch } = recordingFetch(() => response);
    const loaded = await loadGitHubArchive('https://github.com/octo/hello', { fetch });
    // CHANGED from 2: package-lock.json is now read for resolved npm versions.
    expect((await loaded.reader.list()).length).toBe(3);
  });
});

describe('loadGitHubArchive – HTTP errors', () => {
  async function codeFor(response: Response): Promise<ArchiveError> {
    const { fetch } = recordingFetch(() => response);
    return failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch }));
  }

  it('maps 404 to not-found with guidance about public repositories', async () => {
    const error = await codeFor(new Response('{"message":"Not Found"}', { status: 404 }));
    expect(error.code).toBe('not-found');
    expect(error.status).toBe(404);
    expect(error.message).toContain('public');
  });

  it('maps 403 with no remaining quota to rate-limited and reports the reset time', async () => {
    const reset = 1_900_000_000;
    const error = await codeFor(
      new Response('{}', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) },
      }),
    );
    expect(error.code).toBe('rate-limited');
    expect(error.resetAt).toBe(new Date(reset * 1000).toISOString());
    expect(error.message).toContain(error.resetAt as string);
  });

  it('maps 429 to rate-limited even without reset headers', async () => {
    const error = await codeFor(new Response('{}', { status: 429 }));
    expect(error.code).toBe('rate-limited');
    expect(error.resetAt).toBeUndefined();
    expect(error.message).toContain('later');
  });

  it('treats a 403 that still has quota as a plain http-error', async () => {
    const error = await codeFor(new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '12' } }));
    expect(error.code).toBe('http-error');
    expect(error.status).toBe(403);
  });

  it('maps a 500 to http-error carrying the status', async () => {
    const error = await codeFor(new Response('oops', { status: 500 }));
    expect(error.code).toBe('http-error');
    expect(error.message).toContain('500');
  });

  it('never includes the request URL or response body in an error message', async () => {
    const messages: string[] = [];
    for (const status of [404, 403, 429, 500]) {
      const error = await codeFor(new Response('SECRET-BODY ghp_leak', { status }));
      messages.push(error.message);
    }
    for (const message of messages) {
      expect(message).not.toContain('api.github.com');
      expect(message).not.toContain('octo/hello');
      expect(message).not.toContain('SECRET-BODY');
    }
  });
});

describe('loadGitHubArchive – download caps', () => {
  it('rejects early when Content-Length exceeds the cap', async () => {
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: 1000 };
    const { fetch } = recordingFetch(() => zipResponse(FIXTURE, { 'content-length': '5000' }));
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('archive-too-large');
  });

  it('enforces the cap while streaming when Content-Length is missing or false', async () => {
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: FIXTURE.length - 1 };
    const { fetch } = recordingFetch(() => zipResponse(FIXTURE, { 'content-length': '10' }));
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('archive-too-large');
  });

  it('enforces the cap on a response without a stream body', async () => {
    const response = {
      ok: true,
      status: 200,
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => new ArrayBuffer(2000),
    } as unknown as Response;
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: 1000 };
    const { fetch } = recordingFetch(() => response);
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch, limits }));
    expect(error.code).toBe('archive-too-large');
  });

  it('passes the same limits to the reader so a zip bomb is rejected on list()', async () => {
    const bomb = makeZipball({ 'bomb.txt': '\0'.repeat(3 * 1024 * 1024) });
    const limits = { ...DEFAULT_ARCHIVE_LIMITS, maxTotalUncompressedBytes: 1024 * 1024 };
    const { fetch } = recordingFetch(() => zipResponse(bomb));
    const loaded = await loadGitHubArchive('https://github.com/octo/hello', { fetch, limits });
    const error = await failureOf(loaded.reader.list());
    expect(error.code).toBe('uncompressed-too-large');
  });
});

describe('loadGitHubArchive – network failures and credential hygiene', () => {
  it('maps a rejected fetch to a generic network error without leaking its text', async () => {
    const { fetch } = recordingFetch(() => {
      throw new Error('connect failed to https://api.github.com/... token=ghp_SECRET_TOKEN');
    });
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('network');
    expect(error.message).not.toContain('ghp_SECRET_TOKEN');
    expect(error.message).not.toContain('api.github.com');
  });

  it('maps an interrupted body stream to a network error', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('socket reset ghp_SECRET_TOKEN'));
      },
    });
    const { fetch } = recordingFetch(() => new Response(stream, { status: 200 }));
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch }));
    expect(error.code).toBe('network');
    expect(error.message).not.toContain('ghp_SECRET_TOKEN');
  });

  it('times out a request that never completes and aborts it', async () => {
    let aborted = false;
    const fetch: FetchLike = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch, timeoutMs: 20 }));
    expect(error.code).toBe('timeout');
    expect(aborted).toBe(true);
  });

  it('times out a body that stalls after the response starts', async () => {
    // Like a real fetch body, the stream errors when the request is aborted.
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const fetch: FetchLike = (_url, init) => {
      init.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
      return Promise.resolve(new Response(stream, { status: 200 }));
    };
    const error = await failureOf(loadGitHubArchive('https://github.com/octo/hello', { fetch, timeoutMs: 20 }));
    expect(error.code).toBe('timeout');
  });
});

describe('loadGitHubArchive – end to end with scanRepo', () => {
  const clock: Clock = { now: () => new Date('2026-11-01T00:00:00Z') };
  const http: HttpClient = {
    get: async (url: string) => {
      if (url.includes('/nodejs/18.json')) {
        return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30', latest: '18.20.0' }) };
      }
      return { ok: false, status: 404, json: async () => null };
    },
  };

  it('scans a downloaded repository and reports cited findings with repo-relative paths', async () => {
    const { fetch } = recordingFetch(() => zipResponse(FIXTURE));
    const { reader } = await loadGitHubArchive('https://github.com/octo/hello', { fetch });
    const result = await scanRepo({ fileReader: reader, httpClient: http, clock });

    const node = result.findings.find(f => f.artifact.product === 'nodejs');
    expect(node?.status).toBe('dead');
    expect(node?.artifact.locations[0]).toMatchObject({ file: '.nvmrc', line: 1 });
    expect(node?.eolInfo.sourceUrl).toBe('https://endoflife.date/nodejs');

    const go = result.findings.find(f => f.artifact.product === 'go');
    expect(go?.status).toBe('unknown');
    expect(go?.artifact.locations[0]).toMatchObject({ file: 'go.mod', line: 3 });

    const files = result.findings.flatMap(f => f.artifact.locations.map(l => l.file));
    expect(files.some(f => f.includes('node_modules') || f.includes('package-lock'))).toBe(false);
    expect(files.some(f => f.startsWith('octo-hello-abc1234'))).toBe(false);
  });
});
