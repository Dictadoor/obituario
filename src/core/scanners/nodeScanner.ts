/**
 * Node.js version scanner.
 * Detects: .nvmrc, .node-version, package.json#engines.node
 *
 * Product slug: "nodejs" — the endoflife.date slug for Node.js.
 * This is distinct from the Docker Hub image name "node" used by dockerScanner.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';

const DECODER = new TextDecoder();

/** Strips semver range operators and returns a bare major cycle string. */
function normaliseCycle(raw: string): string {
  // Remove leading ^~>=<v and whitespace
  const stripped = raw.replace(/^[>=<^~v\s]+/, '').trim();
  // Drop pre-release / build metadata suffixes
  const bare = stripped.split(/[-+]/)[0] ?? stripped;
  // Reduce to major only (e.g. "20.11.1" → "20", "18.x" → "18")
  const parts = bare.split('.');
  return parts[0] ?? bare;
}

export async function nodeScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    // .nvmrc or .node-version: single line, e.g. "20.11.1" or "lts/iron"
    if (name === '.nvmrc' || name === '.node-version') {
      // Use OS-agnostic line splitting: split on \r\n or \n, take first non-empty line
      const raw = DECODER.decode(await file.read());
      const firstLine = raw.split(/\r?\n/)[0]?.trim() ?? '';

      // Skip LTS alias lines — no specific version to look up
      if (!firstLine.startsWith('lts/') && firstLine.length > 0) {
        const cycle = normaliseCycle(firstLine);
        if (cycle) {
          const loc: Location = { file: file.path, line: 1, raw: firstLine };
          artifacts.push({
            ecosystem: 'nodejs',
            product: 'nodejs',  // endoflife.date slug
            cycle,
            locations: [loc],
          });
        }
      }
      continue;
    }

    // package.json – engines.node
    if (name === 'package.json') {
      const raw = DECODER.decode(await file.read());
      let pkg: unknown;
      try {
        pkg = JSON.parse(raw);
      } catch {
        continue;
      }

      // Guard: pkg must be a plain object
      if (typeof pkg !== 'object' || pkg === null || Array.isArray(pkg)) continue;

      const pkgObj = pkg as Record<string, unknown>;
      const enginesField = pkgObj['engines'];

      // engines field present but not an object (e.g. null, string) — skip safely
      if (enginesField === null || enginesField === undefined) continue;
      if (typeof enginesField !== 'object' || Array.isArray(enginesField)) continue;

      const engines = enginesField as Record<string, unknown>;
      const nodeRange = engines['node'];
      if (typeof nodeRange !== 'string') continue;

      const cycle = normaliseCycle(nodeRange);
      if (!cycle) continue;

      // Locate the "node" key in the raw text for a correct line number
      const lines = raw.split(/\r?\n/);
      const lineIdx = lines.findIndex(l => /"node"\s*:/.test(l));
      const lineNum = lineIdx >= 0 ? lineIdx + 1 : 1;

      const loc: Location = { file: file.path, line: lineNum, raw: nodeRange };
      artifacts.push({
        ecosystem: 'nodejs',
        product: 'nodejs',  // endoflife.date slug
        cycle,
        locations: [loc],
      });
    }
  }

  return artifacts;
}
