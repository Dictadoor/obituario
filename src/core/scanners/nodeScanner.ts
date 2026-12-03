/**
 * Node.js version scanner.
 * Detects:
 *   .nvmrc, .node-version     a declared version ("20.11.1"); aliases such as "lts/iron" are skipped
 *   package.json volta.node   the version Volta pins
 *   package.json engines.node a requirement: a single cycle ("^20", "20.x") is looked up,
 *                             a range (">=18") is kept as a requirement and never evaluated
 *
 * Product slug: "nodejs" — the endoflife.date slug for Node.js.
 * This is distinct from the Docker Hub image name "node" used by dockerScanner.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Requirement } from '../models.js';
import { jsonKeyLine } from '../jsonLines.js';
import { fromConstraint, fromVersionFile } from '../versionConstraint.js';

const DECODER = new TextDecoder();

/** First line that is neither empty nor a comment, with its 1-based number. */
export function firstValueLine(text: string): { value: string; line: number } | null {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const value = (lines[i] ?? '').replace(/#.*$/, '').trim();
    if (value !== '') return { value, line: i + 1 };
  }
  return null;
}

/** A nested string field of parsed JSON, or undefined. */
function stringAt(root: unknown, path: readonly string[]): string | undefined {
  let node: unknown = root;
  for (const key of path) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === 'string' ? node : undefined;
}

export async function nodeScanner(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const found: Array<Artifact | Requirement> = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    if (name === '.nvmrc' || name === '.node-version') {
      const first = firstValueLine(DECODER.decode(await file.read()));
      if (first === null) continue;
      const evidence = fromVersionFile('nodejs', 'nodejs', first.value, { file: file.path, line: first.line, raw: first.value });
      if (evidence !== null) found.push(evidence);
      continue;
    }

    if (name === 'package.json') {
      const raw = DECODER.decode(await file.read());
      let pkg: unknown;
      try {
        pkg = JSON.parse(raw);
      } catch {
        continue;
      }

      const engine = stringAt(pkg, ['engines', 'node']);
      if (engine !== undefined && engine.trim() !== '') {
        const line = jsonKeyLine(raw, ['engines', 'node']) ?? 1;
        found.push(fromConstraint('nodejs', 'nodejs', engine, { file: file.path, line, raw: engine, evidence: 'requirement' }));
      }

      const volta = stringAt(pkg, ['volta', 'node']);
      if (volta !== undefined) {
        const line = jsonKeyLine(raw, ['volta', 'node']) ?? 1;
        const evidence = fromVersionFile('nodejs', 'nodejs', volta.trim(), { file: file.path, line, raw: volta });
        if (evidence !== null) found.push(evidence);
      }
    }
  }

  return found;
}
