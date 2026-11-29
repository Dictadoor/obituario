/**
 * Obituario – which repository paths can possibly contain a declaration.
 *
 * Remote transports that fetch files one by one (the browser tree transport)
 * use this to skip content no scanner reads: images, documentation, styles,
 * fonts and so on. It is deliberately a superset of what the scanners accept,
 * so it can only cause extra downloads, never a missed declaration. A guard
 * test runs every on-disk fixture through it to catch drift.
 */

import { SCANNABLE_EXTENSIONS } from './scanners/aiModelScanner.js';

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
  if (name.startsWith('docker-compose') && (name.endsWith('.yml') || name.endsWith('.yaml'))) return true;
  const ext = extensionOf(name);
  if (INFRA_EXTENSIONS.has(ext)) return true;
  // Includes .github/workflows/*.yml and every source file the AI model scanner reads.
  return SCANNABLE_EXTENSIONS.has(ext) || name === '.env';
}
