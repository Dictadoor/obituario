/**
 * Obituario – HTTP helpers shared by the GitHub transports.
 *
 * Nothing here ever puts a URL, a response body or an underlying exception
 * message into an error, so no token or path can leak into logs or the UI.
 */

import { ArchiveError } from '../core/archiveLimits.js';

/** Same shape as the global `fetch`. Inject a stub in tests. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function rateLimitError(response: Response): ArchiveError {
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  const resetAt = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : undefined;
  const when = resetAt !== undefined ? ` Try again after ${resetAt}.` : ' Try again later.';
  return new ArchiveError('rate-limited', `GitHub rate limit reached.${when}`, {
    status: response.status,
    ...(resetAt !== undefined ? { resetAt } : {}),
  });
}

/** Maps a failed GitHub API response to a typed error. */
export function statusError(response: Response): ArchiveError {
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

const archiveTooLarge = () => new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');

/**
 * Reads a response body and fails as soon as it passes `maxBytes`: first on a
 * declared Content-Length, then while streaming, so no byte past the cap is kept.
 * @param tooLarge Builds the error for an overflow. Defaults to 'archive-too-large'.
 */
export async function readCapped(
  response: Response,
  maxBytes: number,
  tooLarge: () => ArchiveError = archiveTooLarge,
): Promise<Uint8Array> {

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
