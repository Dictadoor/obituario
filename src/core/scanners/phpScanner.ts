/**
 * PHP version scanner.
 * Detects, at any depth (vendor/ is excluded before scanners run):
 *   composer.json require.php          a version requirement (evidence "requirement")
 *   composer.json config.platform.php  Composer's platform target: the PHP version Composer
 *                                      resolves dependencies for (evidence "platform")
 *   .php-version                       a declared version (phpenv, Symfony CLI)
 *
 * Each value is looked up only when it admits a single release cycle
 * ("8.1.2", "~8.1.0", "8.1.*"); ranges such as ">=8.0" or "^7.4 || ^8.0" stay
 * requirements. Product slug: "php" (endoflife.date, cycles "8.1", "8.2", ...).
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, EvidenceKind, Requirement } from '../models.js';
import { jsonKeyLine } from '../jsonLines.js';
import { fromConstraint, fromVersionFile } from '../versionConstraint.js';
import { firstValueLine } from './nodeScanner.js';

const DECODER = new TextDecoder();

/** composer.json fields read, with the kind of evidence each one is. */
const COMPOSER_FIELDS: ReadonlyArray<{ path: readonly string[]; evidence: EvidenceKind }> = [
  { path: ['require', 'php'], evidence: 'requirement' },
  { path: ['config', 'platform', 'php'], evidence: 'platform' },
];

function stringAt(root: unknown, path: readonly string[]): string | undefined {
  let node: unknown = root;
  for (const key of path) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === 'string' ? node : undefined;
}

export async function phpScanner(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const found: Array<Artifact | Requirement> = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    if (name === '.php-version') {
      const first = firstValueLine(DECODER.decode(await file.read()));
      if (first === null) continue;
      const evidence = fromVersionFile('php', 'php', first.value, { file: file.path, line: first.line, raw: first.value });
      if (evidence !== null) found.push(evidence);
      continue;
    }

    if (name !== 'composer.json') continue;
    const raw = DECODER.decode(await file.read());
    let composer: unknown;
    try {
      composer = JSON.parse(raw);
    } catch {
      continue;
    }
    for (const field of COMPOSER_FIELDS) {
      const value = stringAt(composer, field.path);
      if (value === undefined || value.trim() === '') continue;
      const line = jsonKeyLine(raw, field.path) ?? 1;
      const text = (raw.split(/\r?\n/)[line - 1] ?? '').trim().replace(/,$/, '');
      const location = { file: file.path, line, raw: text === '' ? value : text, evidence: field.evidence };
      found.push(fromConstraint('php', 'php', value, location));
    }
  }

  return found;
}
