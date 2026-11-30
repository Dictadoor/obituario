/**
 * Obituario – public GitHub repository loader, ZIP transport (FR-01).
 *
 * Downloads a public repository as a ZIP from the GitHub REST API
 *   GET https://api.github.com/repos/{owner}/{repo}/zipball[/{ref}]
 * which answers 302 to codeload.github.com.
 *
 * USE THIS TRANSPORT IN NODE (CLI, MCP server, tests), NOT IN A BROWSER.
 * Measured on 2026-11-29: api.github.com answers the zipball request with
 * `302` and `Access-Control-Allow-Origin: *`, but the redirect target
 * codeload.github.com answers `200` with
 * `Access-Control-Allow-Origin: https://render.githubusercontent.com`.
 * A page on any other origin therefore cannot read the ZIP body. Browsers use
 * the tree transport in GitHubTreeLoader.ts instead. No proxy is involved.
 *
 * Request hygiene (also applies in Node):
 *   - The only request header is `Accept`.
 *   - `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`: no cookies, no
 *     Authorization header, no referrer. There is deliberately no token option.
 *     Public repositories only; private repositories answer 404.
 *   - Unauthenticated API use is limited to 60 requests per hour per IP. A
 *     rate-limit answer becomes ArchiveError('rate-limited') with `resetAt`.
 *
 * Limits: Content-Length is checked up front and the body is read under a hard
 * byte cap, so a server that omits or lies about the length cannot exhaust memory.
 * Errors never include the request URL, response bodies, or exception text.
 */

import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';
import { parseGitHubUrl, type GitHubRepoRef } from '../core/githubUrl.js';
import { readCapped, statusError, type FetchLike } from './githubHttp.js';
import { ZipFileReader } from './ZipFileReader.js';

export type { FetchLike } from './githubHttp.js';

export interface LoadOptions {
  fetch?: FetchLike;
  limits?: ArchiveLimits;
  /** Abort a request after this many milliseconds. Default 30 000. */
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
    return { reader: new ZipFileReader(data, limits, { wrapper: 'github' }), repo, bytes: data.length };
  } finally {
    clearTimeout(timer);
  }
}
