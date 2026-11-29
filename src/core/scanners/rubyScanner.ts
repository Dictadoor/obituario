/**
 * Ruby version scanner.
 * Detects: .ruby-version, Gemfile `ruby` directive.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact } from '../models.js';

const DECODER = new TextDecoder();

/** Returns a Ruby cycle string, e.g. "3.2" from "3.2.4". */
function normaliseCycle(raw: string): string {
  const stripped = raw.replace(/^[>=<^~v\s]+/, '').trim();
  const bare = stripped.split(/[-+]/)[0] ?? stripped;
  const parts = bare.split('.');
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}`;
  return bare;
}

export async function rubyScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    if (name === '.ruby-version') {
      const version = DECODER.decode(await file.read()).trim();
      if (version) {
        const cycle = normaliseCycle(version);
        artifacts.push({
          ecosystem: 'ruby',
          product: 'ruby',
          cycle,
          locations: [{ file: file.path, line: 1, raw: version }],
        });
      }
      continue;
    }

    if (name === 'Gemfile') {
      const text = DECODER.decode(await file.read());
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // ruby '3.2.4' or ruby "~> 3.2"
        const match = line.match(/^\s*ruby\s+['"]([^'"]+)['"]/);
        if (match && match[1]) {
          const cycle = normaliseCycle(match[1]);
          artifacts.push({
            ecosystem: 'ruby',
            product: 'ruby',
            cycle,
            locations: [{ file: file.path, line: i + 1, raw: line.trim() }],
          });
        }
      }
    }
  }

  return artifacts;
}
