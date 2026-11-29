/**
 * Go version scanner.
 * Detects: go.mod `go` directive.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';

const DECODER = new TextDecoder();

export async function goScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';
    if (name !== 'go.mod') continue;

    const text = DECODER.decode(await file.read());
    const lines = text.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      // e.g. "go 1.22" or "go 1.22.3"
      const match = line.match(/^\s*go\s+(\d+\.\d+(?:\.\d+)?)\s*$/);
      if (match && match[1]) {
        // Go cycle = major.minor (e.g. "1.22")
        const full = match[1];
        const parts = full.split('.');
        const cycle = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : full;
        const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
        artifacts.push({ ecosystem: 'go', product: 'go', cycle, locations: [loc] });
      }
    }
  }

  return artifacts;
}
