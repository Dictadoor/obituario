/**
 * Obituario – public GitHub repository loader, browser tree transport (FR-01).
 *
 * Why this exists: measured on 2026-11-29, the anonymous zipball request to
 * api.github.com answers 302 with `Access-Control-Allow-Origin: *`, but the
 * codeload.github.com target answers 200 with
 * `Access-Control-Allow-Origin: https://render.githubusercontent.com`, so a
 * browser on our origin cannot read the ZIP. This transport avoids codeload
 * and uses no proxy:
 *
 *   1. GET api.github.com/repos/{o}/{r}/commits/{ref}   ref → immutable commit SHA
 *      (no ref: GET api.github.com/repos/{o}/{r} for the default branch first)
 *   2. GET api.github.com/repos/{o}/{r}/git/trees/{sha}?recursive=1
 *      A tree with `truncated: true` is rejected, never scanned partially.
 *   3. GET raw.githubusercontent.com/{o}/{r}/{sha}/{path} for each eligible file,
 *      pinned to the SHA so every file comes from the same commit.
 *
 * Unauthenticated API budget: 2 or 3 requests of the 60 per hour per IP; raw
 * file downloads do not count against the REST API limit.
 *
 * Request hygiene: a single `Accept` header on API calls and no custom headers on
 * raw calls (both CORS-simple, no preflight), `credentials: 'omit'`,
 * `referrerPolicy: 'no-referrer'`, no token option.
 *
 * Bounds: tree entry count, declared total size and per-file size are checked
 * from tree metadata before any file is fetched. Each raw body is then capped
 * at its own tree-declared size while it is read, so a response larger than
 * the listing claimed is rejected at the first chunk past the cap and is never
 * stored. API JSON bodies have a separate metadata cap. Downloads run with
 * bounded concurrency and each request has its own timeout. Errors never
 * contain URLs, paths, bodies or exception text.
 */

import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';
import { normaliseArchivePath } from '../core/archivePath.js';
import { shouldExclude } from '../core/exclusions.js';
import { parseGitHubUrl, type GitHubRepoRef } from '../core/githubUrl.js';
import type { FileEntry, FileReader } from '../core/ports.js';
import { isScanTarget } from '../core/scanTargets.js';
import { readCapped, statusError, type FetchLike } from './githubHttp.js';

export interface TreeLoadOptions {
  fetch?: FetchLike;
  limits?: ArchiveLimits;
  /** Per-request timeout in milliseconds. Default 30 000. */
  timeoutMs?: number;
  /** Maximum simultaneous file downloads. Default 6, clamped to 1..16. */
  concurrency?: number;
  /** Maximum number of files downloaded for one scan. Default 2 000. */
  maxFiles?: number;
  /** Byte cap for API JSON responses (repo, commit, tree). Default 16 MiB. */
  maxMetadataBytes?: number;
}

export interface LoadedTree {
  reader: FileReader;
  repo: GitHubRepoRef;
  /** The immutable commit every file was read from. */
  commitSha: string;
  /** Number of files downloaded. */
  files: number;
  /** Total bytes downloaded for those files. */
  bytes: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_CONCURRENCY = 6;
const MAX_CONCURRENCY = 16;
const DEFAULT_MAX_FILES = 2_000;
const DEFAULT_MAX_METADATA_BYTES = 16 * 1024 * 1024;
const SHA_PATTERN = /^[0-9a-f]{40}$/;

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

function repoPath(repo: GitHubRepoRef): string {
  return `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function invalidResponse(): ArchiveError {
  return new ArchiveError('invalid-response', 'GitHub returned an unexpected response.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface Requester {
  /** GET with a hard byte cap enforced while reading, and a per-request timeout. */
  get(url: string, accept: string | null, maxBytes: number, tooLarge?: () => ArchiveError): Promise<Uint8Array>;
}

/** A raw file sent more bytes than the tree listing declared for it. */
function sizeMismatch(): ArchiveError {
  return new ArchiveError(
    'archive-too-large',
    'A file from GitHub was larger than the repository listing declared.',
  );
}

function makeRequester(doFetch: FetchLike, timeoutMs: number): Requester {
  return {
    async get(url, accept, maxBytes, tooLarge) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        let response: Response;
        try {
          response = await doFetch(url, {
            method: 'GET',
            headers: accept === null ? {} : { Accept: accept },
            credentials: 'omit',
            redirect: 'follow',
            referrerPolicy: 'no-referrer',
            signal: controller.signal,
          });
        } catch {
          if (controller.signal.aborted) throw new ArchiveError('timeout', 'A request to GitHub timed out.');
          throw new ArchiveError('network', 'Could not reach GitHub.');
        }
        if (!response.ok) throw statusError(response);
        try {
          return await readCapped(response, maxBytes, tooLarge);
        } catch (error) {
          if (error instanceof ArchiveError) throw error;
          if (controller.signal.aborted) throw new ArchiveError('timeout', 'A request to GitHub timed out.');
          throw new ArchiveError('network', 'A download from GitHub was interrupted.');
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

async function getJson(requester: Requester, url: string, maxBytes: number): Promise<unknown> {
  const bytes = await requester.get(url, 'application/vnd.github+json', maxBytes);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw invalidResponse();
  }
}

async function resolveCommitSha(requester: Requester, repo: GitHubRepoRef, maxBytes: number): Promise<string> {
  let ref = repo.ref;
  if (ref === null) {
    const info = await getJson(requester, `${API}/repos/${repoPath(repo)}`, maxBytes);
    if (!isRecord(info) || typeof info['default_branch'] !== 'string' || info['default_branch'] === '') {
      throw invalidResponse();
    }
    ref = info['default_branch'];
  }
  if (SHA_PATTERN.test(ref)) return ref;
  const commit = await getJson(requester, `${API}/repos/${repoPath(repo)}/commits/${encodePath(ref)}`, maxBytes);
  if (!isRecord(commit) || typeof commit['sha'] !== 'string' || !SHA_PATTERN.test(commit['sha'])) {
    throw invalidResponse();
  }
  return commit['sha'];
}

interface Blob {
  path: string;
  size: number;
}

/** Validates tree metadata against the limits and returns the files worth fetching. */
function selectBlobs(tree: unknown, limits: ArchiveLimits, maxFiles: number): Blob[] {
  if (!isRecord(tree) || !Array.isArray(tree['tree'])) throw invalidResponse();
  if (tree['truncated'] === true) {
    throw new ArchiveError(
      'tree-truncated',
      'GitHub returned an incomplete file list for this repository, so it cannot be scanned reliably in the browser.',
    );
  }
  const entries = tree['tree'] as unknown[];
  if (entries.length > limits.maxEntries) {
    throw new ArchiveError('too-many-entries', 'The repository has too many entries.');
  }

  let declaredTotal = 0;
  const selected: Blob[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry['path'] !== 'string' || typeof entry['type'] !== 'string') {
      throw invalidResponse();
    }
    // Submodules ("commit") and directories ("tree") have no content to scan.
    if (entry['type'] !== 'blob') continue;
    const size = entry['size'];
    if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) throw invalidResponse();
    // Symlinks have mode 120000; their content is a path, not a declaration.
    if (entry['mode'] === '120000') continue;

    declaredTotal += size;
    if (declaredTotal > limits.maxTotalUncompressedBytes) {
      throw new ArchiveError('uncompressed-too-large', 'The repository is larger than the allowed size.');
    }

    const path = normaliseArchivePath(entry['path']);
    if (path === '' || size > limits.maxFileBytes) continue;
    if (shouldExclude(path, size) || !isScanTarget(path)) continue;
    selected.push({ path, size });
  }

  if (selected.length > maxFiles) {
    throw new ArchiveError('too-many-entries', 'The repository has too many files to scan in the browser.');
  }
  return selected.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Runs `worker` over `items` with at most `limit` in flight; the first failure stops new work. */
async function mapBounded<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failure: unknown = null;
  const run = async (): Promise<void> => {
    while (failure === null && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await worker(items[index] as T);
      } catch (error) {
        if (failure === null) failure = error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  if (failure !== null) throw failure;
  return results;
}

/**
 * Loads a public GitHub repository for scanning, using only CORS-readable endpoints.
 * @param target A github.com URL or an already parsed reference.
 */
export async function loadGitHubTree(
  target: string | GitHubRepoRef,
  options: TreeLoadOptions = {},
): Promise<LoadedTree> {
  const repo = typeof target === 'string' ? parseGitHubUrl(target) : target;
  const limits = options.limits ?? { ...DEFAULT_ARCHIVE_LIMITS };
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const requester = makeRequester(doFetch, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const requested = options.concurrency ?? DEFAULT_CONCURRENCY;
  const concurrency = Number.isFinite(requested)
    ? Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(requested)))
    : DEFAULT_CONCURRENCY;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const maxMetadataBytes = options.maxMetadataBytes ?? DEFAULT_MAX_METADATA_BYTES;

  const commitSha = await resolveCommitSha(requester, repo, maxMetadataBytes);
  const tree = await getJson(
    requester,
    `${API}/repos/${repoPath(repo)}/git/trees/${commitSha}?recursive=1`,
    maxMetadataBytes,
  );
  const blobs = selectBlobs(tree, limits, maxFiles);

  // Every file is read from the same immutable commit, and each body is capped
  // at the size the tree declared for that blob while it is being read. A
  // response that sends more is rejected at the first chunk past the cap and
  // never stored. selectBlobs already proved that the declared sizes of all
  // files sum to at most maxTotalUncompressedBytes and that each is at most
  // maxFileBytes, so these per-entry caps also bound the total accepted bytes.
  const contents = await mapBounded(blobs, concurrency, blob =>
    requester.get(
      `${RAW}/${repoPath(repo)}/${commitSha}/${encodePath(blob.path)}`,
      null,
      blob.size,
      sizeMismatch,
    ),
  );

  let bytes = 0;
  const entries: FileEntry[] = blobs.map((blob, index) => {
    const data = contents[index] as Uint8Array;
    bytes += data.length;
    return { path: blob.path, size: data.length, read: async () => data };
  });

  return { reader: { list: async () => entries }, repo, commitSha, files: entries.length, bytes };
}
