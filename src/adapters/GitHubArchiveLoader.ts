/**
 * Obituario – public GitHub repository loader (FR-01, Phase B).
 *
 * Downloads a public repository as a ZIP from the GitHub REST API
 *   GET https://api.github.com/repos/{owner}/{repo}/zipball[/{ref}]
 * which answers 302 to codeload.github.com. Both hosts send permissive CORS
 * headers for anonymous requests, so this runs directly in a browser.
 *
 * Browser/CORS design:
 *   - The only request header is `Accept`, which is CORS-safelisted, so the
 *     browser sends a simple request with no preflight. Adding a custom header
 *     (for example X-GitHub-Api-Version) would trigger a preflight that the
 *     codeload redirect target does not need to answer.
 *   - `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`: no cookies, no
 *     Authorization header, no referrer. This loader deliberately has no token
 *     option. Public repositories only; private repositories answer 404.
 *   - Unauthenticated API use is limited to 60 requests per hour per IP. A
 *     rate-limit answer becomes ArchiveError('rate-limited') with `resetAt`.
 *
 * Limits: Content-Length is checked up front and the body is read under a hard
 * byte cap, so a server that omits or lies about the length cannot exhaust memory.
 *
 * Errors never include the request URL, response bodies, or underlying
 * exception text, so nothing sensitive can reach logs or the UI.
 */

import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';
import { parseGitHubUrl, type GitHubRepoRef } from '../core/githubUrl.js';
import { ZipFileReader } from './ZipFileReader.js';

/** Same shape as the global `fetch`. Inject a stub in tests. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface LoadOptions {
  fetch?: FetchLike;
  limits?: ArchiveLimits;
  /** Abort the download after this many milliseconds. Default 30 000. */
  timeoutMs?: number;
}

export interface LoadedArchive {
  reader: ZipFileReader;
  repo: GitHubRepoRef;
  /** Size of the downloaded archive in bytes. */
  bytes: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/** Builds the zipball URL. Each ref segment is percent-encoded. */
export function buildZipballUrl(repo: GitHubRepoRef): string {
  const base = `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/zipball`;
  if (repo.ref === null) return base;
  return `${base}/${repo.ref.split('/').map(encodeURIComponent).join('/')}`;
}

function rateLimitError(response: Response): ArchiveError {
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  const resetAt = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : undefined;
  const when = resetAt !== undefined ? ` Try again after ${resetAt}.` : ' Try again later.';
  return new ArchiveError('rate-limited', `GitHub rate limit reached.${when}`, {
    status: response.status,
    ...(resetAt !== undefined ? { resetAt } : {}),
  });
}

function statusError(response: Response): ArchiveError {
  if (response.status === 404) {
    return new ArchiveError(
      'not-found',
      'Repository or ref not found. Only public repositories can be scanned.',
      { status: 404 },
    );
  }
  const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
  if (response.status === 429 || (response.status === 403 && exhausted)) return rateLimitError(response);
  return new ArchiveError('http-error', `GitHub answered with HTTP ${response.status}.`, { status: response.status });
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const tooLarge = () => new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');

  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();

  if (response.body === null) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw tooLarge();
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Downloads a public GitHub repository and returns a FileReader over its files.
 * @param target A github.com URL or an already parsed reference.
 */
export async function loadGitHubArchive(
  target: string | GitHubRepoRef,
  options: LoadOptions = {},
): Promise<LoadedArchive> {
  const repo = typeof target === 'string' ? parseGitHubUrl(target) : target;
  const limits = options.limits ?? { ...DEFAULT_ARCHIVE_LIMITS };
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await doFetch(buildZipballUrl(repo), {
        method: 'GET',
        headers: { Accept: 'application/vnd.github+json' },
        credentials: 'omit',
        redirect: 'follow',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new ArchiveError('timeout', 'The download from GitHub timed out.');
      }
      throw new ArchiveError('network', 'Could not reach GitHub.');
    }

    if (!response.ok) throw statusError(response);

    let data: Uint8Array;
    try {
      data = await readCapped(response, limits.maxArchiveBytes);
    } catch (error) {
      if (error instanceof ArchiveError) throw error;
      if (controller.signal.aborted) throw new ArchiveError('timeout', 'The download from GitHub timed out.');
      throw new ArchiveError('network', 'The download from GitHub was interrupted.');
    }
    return { reader: new ZipFileReader(data, limits), repo, bytes: data.length };
  } finally {
    clearTimeout(timer);
  }
}
