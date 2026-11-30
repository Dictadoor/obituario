/**
 * Obituario – deep link: `?repo=owner/repo` scans that public repository on load.
 *
 * Accepted values: "owner/repo", "owner/repo/tree/<ref>", or a full
 * "https://github.com/…" URL. The value is only turned into a GitHub URL here;
 * validation stays in parseGitHubUrl, so anything malformed is rejected by the
 * same strict parser, with the same translated error, as a typed URL.
 */

export const REPO_PARAM = 'repo';
const MAX_VALUE_LENGTH = 300;
const SHORT_FORM = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+(\/tree\/\S+)?$/;

/** The GitHub URL to scan for a query string such as "?repo=Dictadoor/obituario", or null. */
export function repoFromSearch(search: string): string | null {
  let value: string | null;
  try {
    value = new URLSearchParams(search).get(REPO_PARAM);
  } catch {
    return null;
  }
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > MAX_VALUE_LENGTH) return null;
  return SHORT_FORM.test(trimmed) ? `https://github.com/${trimmed}` : trimmed;
}

/**
 * The `?repo=` value that links back to a scanned repository. An explicit
 * branch, tag or commit SHA is kept as `/tree/<ref>`, so reloading or sharing
 * the link scans the same ref instead of the default branch.
 */
export function searchForRepo(owner: string, repo: string, ref: string | null = null): string {
  const base = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const tree = ref === null || ref === '' ? '' : `/tree/${ref.split('/').map(encodeURIComponent).join('/')}`;
  return `?${REPO_PARAM}=${base}${tree}`;
}
