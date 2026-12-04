/**
 * Obituario – which repository paths can possibly contain a declaration.
 *
 * Remote transports that fetch files one by one (the browser tree transport)
 * use this to skip content no scanner reads: images, documentation, styles,
 * fonts and so on. It is deliberately a superset of what the scanners accept,
 * so it can only cause extra downloads, never a missed declaration. A guard
 * test runs every on-disk fixture through it to catch drift.
 *
 * READMEs are the one exception that needs context: only a project README is
 * read (the root, or a folder with its own composer.json). scanTargetFilter, built
 * from every path in the source, adds those; readers use it instead of isScanTarget.
 */

import { SCANNABLE_EXTENSIONS } from './scanners/aiModelScanner.js';
import { isComposeFile } from './scanners/dockerScanner.js';
import { isProjectReadme, projectDirs } from './scanners/readmeScanner.js';

/** Files recognised by exact name by the version scanners. */
const EXACT_NAMES = new Set([
  '.nvmrc',
  '.node-version',
  'package.json',
  '.python-version',
  'Pipfile',
  'pyproject.toml',
  'runtime.txt',
  'go.mod',
  '.ruby-version',
  'Gemfile',
  'global.json',
  'Directory.Build.props',
  'template.yaml',
  'template.yml',
  'serverless.yml',
  'serverless.yaml',
  'composer.json',
  '.php-version',
  '.tool-versions',
  'package-lock.json',
  'npm-shrinkwrap.json',
]);

/** Extensions read by the infrastructure scanners, beyond the AI model source list. */
const INFRA_EXTENSIONS = new Set(['.csproj', '.tf']);

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot);
}

/** True when some scanner might read `path` (forward-slash, repo-relative). */
export function isScanTarget(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (EXACT_NAMES.has(name)) return true;
  if (name === 'Dockerfile' || name.startsWith('Dockerfile.')) return true;
  if (isComposeFile(name)) return true;
  const ext = extensionOf(name);
  if (INFRA_EXTENSIONS.has(ext)) return true;
  // Includes .github/workflows/*.yml and every source file the AI model scanner reads.
  return SCANNABLE_EXTENSIONS.has(ext) || name === '.env';
}

/**
 * The scan-target test for one source, given every path it contains: the
 * path-only rules plus the project READMEs the README fallback reads.
 */
export function scanTargetFilter(paths: Iterable<string>): (path: string) => boolean {
  const dirs = projectDirs(paths);
  return path => isScanTarget(path) || isProjectReadme(path, dirs);
}