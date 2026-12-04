/**
 * npm lockfile scanner: the resolved version of each direct dependency.
 *
 * Reads package-lock.json (or npm-shrinkwrap.json) at any depth, with the
 * package.json in the same folder:
 *   - which packages are direct: package.json dependencies, devDependencies and
 *     optionalDependencies (lockfile v2/v3 also lists them under packages[""]);
 *   - the resolved version: packages["node_modules/<name>"].version (v2/v3), or
 *     dependencies[<name>].version (v1);
 *   - evidence: the lockfile line holding that version ("lockfile"), and the
 *     package.json line declaring the range ("requirement"), kept as written.
 * Each result is an Artifact whose cycle is the resolved version, e.g. vite 7.3.1.
 * Workspace links, git or file sources and missing entries are skipped: they
 * resolve no published version. Transitive dependencies are never reported.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';
import { jsonKeyLine } from '../jsonLines.js';

const DECODER = new TextDecoder();
const LOCKFILES = new Set(['package-lock.json', 'npm-shrinkwrap.json']);
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
/** A published semver version, with an optional pre-release or build suffix. */
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/**
 * A declared range that is not a registry version range: an alias (npm:), a Git
 * source (git+…, git:, github:, gitlab:, bitbucket:, gist:, user/repo), a URL,
 * or a local source (file:, link:, workspace:, a path).
 */
const NON_REGISTRY_RANGE = /^(?:npm:|git\+|git:|github:|gitlab:|bitbucket:|gist:|https?:|file:|link:|workspace:|\.{0,2}\/|~\/|[^\s@:/]+\/[^\s:/]+$)/i;
/** A lockfile `resolved` value that points at a registry tarball, not a Git repository or local path. */
const REGISTRY_RESOLVED = /^https?:\/\/[^\s]+\.tgz(?:[?#].*)?$/i;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');
const lineText = (text: string, line: number) => (text.split(/\r?\n/)[line - 1] ?? '').trim().replace(/,$/, '');

interface Manifest {
  path: string;
  text: string;
  /** Direct dependency name → [field, declared range]. */
  direct: Map<string, [string, string]>;
}

function directOf(json: Record<string, unknown>): Map<string, [string, string]> {
  const direct = new Map<string, [string, string]>();
  for (const field of DEPENDENCY_FIELDS) {
    const deps = json[field];
    if (!isRecord(deps)) continue;
    for (const [name, range] of Object.entries(deps)) {
      if (typeof range === 'string' && !direct.has(name)) direct.set(name, [field, range]);
    }
  }
  return direct;
}

export async function npmLockScanner(files: FileEntry[]): Promise<Artifact[]> {
  const manifests = new Map<string, Manifest>();
  for (const file of files) {
    if ((file.path.split('/').pop() ?? '') !== 'package.json') continue;
    const text = DECODER.decode(await file.read());
    const json = parse(text);
    if (json !== null) manifests.set(dirOf(file.path), { path: file.path, text, direct: directOf(json) });
  }

  // npm installs from npm-shrinkwrap.json and ignores package-lock.json in the same folder.
  const shrinkwrapDirs = new Set(
    files.filter(f => (f.path.split('/').pop() ?? '') === 'npm-shrinkwrap.json').map(f => dirOf(f.path)),
  );

  const artifacts: Artifact[] = [];
  for (const file of files) {
    const fileName = file.path.split('/').pop() ?? '';
    if (!LOCKFILES.has(fileName)) continue;
    if (fileName === 'package-lock.json' && shrinkwrapDirs.has(dirOf(file.path))) continue;
    const text = DECODER.decode(await file.read());
    const lock = parse(text);
    if (lock === null) continue;
    const manifest = manifests.get(dirOf(file.path));
    const packages = isRecord(lock['packages']) ? lock['packages'] : null;
    const root = packages !== null && isRecord(packages['']) ? directOf(packages['']) : new Map<string, [string, string]>();
    // A valid package.json is the authority on what is direct, even when it lists nothing;
    // the lockfile root stands in only when there is no readable package.json.
    const direct = manifest !== undefined ? manifest.direct : root;

    for (const [name, [field, range]] of direct) {
      // Aliases ("npm:other@^1") install another package under this name; Git, URL and local
      // sources resolve no published version of it. Neither has lifecycle data to report.
      if (NON_REGISTRY_RANGE.test(range.trim())) continue;
      let version: unknown;
      let path: string[];
      if (packages !== null) {
        const entry = packages[`node_modules/${name}`];
        if (!isRecord(entry) || entry['link'] === true) continue;
        if (typeof entry['name'] === 'string' && entry['name'] !== name) continue; // alias recorded in the lockfile
        if (typeof entry['resolved'] === 'string' && !REGISTRY_RESOLVED.test(entry['resolved'])) continue;
        version = entry['version'];
        path = ['packages', `node_modules/${name}`, 'version'];
      } else {
        const v1 = isRecord(lock['dependencies']) ? lock['dependencies'][name] : undefined;
        if (!isRecord(v1)) continue;
        if (typeof v1['resolved'] === 'string' && !REGISTRY_RESOLVED.test(v1['resolved'])) continue;
        version = v1['version'];
        path = ['dependencies', name, 'version'];
      }
      if (typeof version !== 'string' || !VERSION.test(version)) continue;

      const lockLine = jsonKeyLine(text, path);
      if (lockLine === null) continue;
      const locations: Location[] = [{ file: file.path, line: lockLine, raw: lineText(text, lockLine), evidence: 'lockfile' }];
      if (manifest !== undefined) {
        const declared = jsonKeyLine(manifest.text, [field, name]);
        if (declared !== null) {
          locations.push({ file: manifest.path, line: declared, raw: lineText(manifest.text, declared) || `"${name}": "${range}"`, evidence: 'requirement' });
        }
      }
      artifacts.push({ ecosystem: 'npm', product: name, cycle: version, locations });
    }
  }
  return artifacts;
}
