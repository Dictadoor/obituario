/**
 * Obituario – GitHub repository URL parsing (FR-01).
 *
 * Accepts only public github.com repository URLs over HTTPS:
 *   https://github.com/<owner>/<repo>
 *   https://github.com/<owner>/<repo>.git
 *   https://github.com/<owner>/<repo>/tree/<ref>      (ref may contain "/")
 *   github.com/<owner>/<repo>                          (scheme optional)
 *
 * Rejected: other hosts, http://, embedded credentials (user:pass@), ports,
 * non-repository paths (issues, blob, pulls, ...), and unsafe ref names.
 *
 * Error messages never echo the input, so a pasted token such as
 * "https://ghp_xxx@github.com/o/r" cannot leak into logs or the UI.
 */

export interface GitHubRepoRef {
  owner: string;
  repo: string;
  /** Branch, tag or commit; null means the repository default branch. */
  ref: string | null;
}

export class InvalidGitHubUrlError extends Error {
  constructor() {
    super('Not a supported public GitHub repository URL. Use https://github.com/<owner>/<repo>.');
    this.name = 'InvalidGitHubUrlError';
  }
}

/** GitHub user and organisation names: alphanumerics and single hyphens, up to 39 chars. */
const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
/** Conservative ref charset; excludes "\", "?", "#", "~", "^", ":", spaces and control chars. */
const REF_PATTERN = /^[A-Za-z0-9._+@/-]{1,200}$/;
const MAX_INPUT_LENGTH = 300;
const ALLOWED_HOSTS = new Set(['github.com', 'www.github.com']);

function isSafeRef(ref: string): boolean {
  if (!REF_PATTERN.test(ref)) return false;
  if (ref.startsWith('/') || ref.endsWith('/') || ref.includes('//')) return false;
  return !ref.split('/').some(part => part === '.' || part === '..' || part.endsWith('.lock'));
}

/** Parses a user-supplied GitHub URL, or throws {@link InvalidGitHubUrlError}. */
export function parseGitHubUrl(input: string): GitHubRepoRef {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_INPUT_LENGTH) throw new InvalidGitHubUrlError();

  let candidate: string;
  if (/^https:\/\//i.test(trimmed)) {
    candidate = trimmed;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    // Any other explicit scheme (http:, ssh:, file:, javascript:, host:port) is refused.
    throw new InvalidGitHubUrlError();
  } else {
    candidate = `https://${trimmed}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new InvalidGitHubUrlError();
  }

  if (url.username !== '' || url.password !== '' || url.port !== '') throw new InvalidGitHubUrlError();
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) throw new InvalidGitHubUrlError();

  let segments: string[];
  try {
    segments = url.pathname
      .split('/')
      .filter(segment => segment.length > 0)
      .map(segment => decodeURIComponent(segment));
  } catch {
    throw new InvalidGitHubUrlError();
  }
  if (segments.length < 2) throw new InvalidGitHubUrlError();

  const owner = segments[0] ?? '';
  const repo = (segments[1] ?? '').replace(/\.git$/i, '');
  if (!OWNER_PATTERN.test(owner)) throw new InvalidGitHubUrlError();
  if (!REPO_PATTERN.test(repo) || repo === '.' || repo === '..') throw new InvalidGitHubUrlError();

  const rest = segments.slice(2);
  if (rest.length === 0) return { owner, repo, ref: null };

  if (rest[0] === 'tree' && rest.length >= 2) {
    const ref = rest.slice(1).join('/');
    if (!isSafeRef(ref)) throw new InvalidGitHubUrlError();
    return { owner, repo, ref };
  }

  throw new InvalidGitHubUrlError();
}
