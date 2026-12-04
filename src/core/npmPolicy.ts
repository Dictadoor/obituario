/**
 * Obituario – npm packages whose maintainers publish a support policy.
 *
 * Starts with Vite. Vite publishes rules, not dates (https://vite.dev/releases,
 * "Supported Versions", read 2026-12-04):
 *   - the current minor gets regular patches;
 *   - the previous major (its latest minor only) and the previous minor get
 *     important fixes and security patches;
 *   - the second-to-last major (its latest minor only) and the second-to-last
 *     minor get security patches;
 *   - all versions before these are no longer supported.
 * The lines are worked out from Vite's published stable releases, read from the
 * npm registry. The same inputs always give the same tier. There is no date, so
 * there is never a countdown.
 *
 * Every other npm package has no reliable lifecycle source here: its support
 * stays unconfirmed and it is never looked up.
 */

import type { EolInfo, SupportTier } from './models.js';
import type { HttpClient } from './ports.js';

export interface NpmPolicy {
  publisher: string;
  sourceUrl: string;
  /** The tier of one installed version, given every published version; null when unconfirmed. */
  classify: (version: string, published: readonly string[]) => { tier: SupportTier; line: string; latest: string } | null;
}

export const hasNpmPolicy = (name: string): boolean => Object.prototype.hasOwnProperty.call(NPM_POLICIES, name);

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;

type Line = readonly [number, number];
const lineKey = (l: Line) => `${l[0]}.${l[1]}`;

/** Release lines (major.minor) with at least one stable release, newest first, and each line's newest patch. */
export function releaseLines(versions: Iterable<string>): Array<{ line: string; latest: string }> {
  const newest = new Map<string, [number, number, number]>();
  for (const v of versions) {
    const m = STABLE.exec(v);
    if (m === null) continue;
    const parts: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const key = `${parts[0]}.${parts[1]}`;
    const known = newest.get(key);
    if (known === undefined || parts[2] > known[2]) newest.set(key, parts);
  }
  return [...newest.values()]
    .sort((a, b) => b[0] - a[0] || b[1] - a[1])
    .map(p => ({ line: `${p[0]}.${p[1]}`, latest: `${p[0]}.${p[1]}.${p[2]}` }));
}

/**
 * Vite's tier for one installed version, given every published version.
 * Null when it cannot be confirmed: a pre-release, or a version that was never
 * published as a stable release.
 */
export function viteTier(version: string, published: readonly string[]): { tier: SupportTier; line: string; latest: string } | null {
  const m = STABLE.exec(version);
  if (m === null || !published.includes(version)) return null;
  const lines = releaseLines(published);
  const current = lines[0];
  if (current === undefined) return null;
  const at = (i: number) => lines[i]?.line;
  const majors = [...new Set(lines.map(l => l.line.split('.')[0]))];
  const latestOfMajor = (i: number) => {
    const major = majors[i];
    return major === undefined ? undefined : lines.find(l => l.line.startsWith(`${major}.`))?.line;
  };
  const line = lineKey([Number(m[1]), Number(m[2])]);
  const latest = lines.find(l => l.line === line)?.latest ?? version;
  if (line === current.line) return { tier: 'regular', line, latest };
  if (line === at(1) || line === latestOfMajor(1)) return { tier: 'important', line, latest };
  if (line === at(2) || line === latestOfMajor(2)) return { tier: 'security', line, latest };
  return { tier: 'unsupported', line, latest };
}

/** Packages with a published support policy Obituario applies. */
export const NPM_POLICIES: Readonly<Record<string, NpmPolicy>> = {
  vite: { publisher: 'Vite', sourceUrl: 'https://vite.dev/releases', classify: viteTier },
};

const REGISTRY = 'https://registry.npmjs.org';
/** The abbreviated document: about 2.4 MB for Vite, against 39 MB for the full one. */
const ABBREVIATED = 'application/vnd.npm.install-v1+json';

/** Every published version of a package, or null when the registry cannot be read. */
async function publishedVersions(http: HttpClient, name: string): Promise<string[] | null> {
  try {
    const response = await http.get(`${REGISTRY}/${name.split('/').map(encodeURIComponent).join('/')}`, { accept: ABBREVIATED });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return null;
    const versions = (body as Record<string, unknown>)['versions'];
    if (typeof versions !== 'object' || versions === null || Array.isArray(versions)) return null;
    return Object.keys(versions);
  } catch {
    return null;
  }
}

/**
 * Looks up npm packages with a published policy. Reads each package's release
 * list at most once per scan. Missing data is { eolDate: null }: unknown, never guessed.
 */
export function createNpmPolicyFetcher(http: HttpClient) {
  const lists = new Map<string, Promise<string[] | null>>();
  return async function npmPolicy(name: string, version: string): Promise<EolInfo> {
    if (!hasNpmPolicy(name)) return { eolDate: null };
    const policy = NPM_POLICIES[name] as NpmPolicy;
    let pending = lists.get(name);
    if (pending === undefined) {
      pending = publishedVersions(http, name);
      lists.set(name, pending);
    }
    const published = await pending;
    if (published === null) return { eolDate: null };
    const verdict = policy.classify(version, published);
    if (verdict === null) return { eolDate: null };
    const current = releaseLines(published)[0];
    return {
      eolDate: null,
      supportPolicy: { tier: verdict.tier, line: verdict.line, publisher: policy.publisher },
      latestRelease: verdict.latest,
      sourceUrl: policy.sourceUrl,
      // An unsupported line moves to the current minor, the one that gets regular patches.
      ...(verdict.tier === 'unsupported' && current !== undefined ? { successor: current.line } : {}),
    };
  };
}

export type NpmPolicyFetcher = ReturnType<typeof createNpmPolicyFetcher>;
