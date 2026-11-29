/**
 * Python version scanner.
 * Detects: .python-version, Pipfile [requires] python_version,
 *          pyproject.toml requires-python, runtime.txt (Python-X.Y)
 */

import type { FileEntry } from '../ports.js';
import type { Artifact } from '../models.js';

const DECODER = new TextDecoder();

function decode(bytes: Uint8Array): string {
  return DECODER.decode(bytes);
}

/** Normalises a Python version to major.minor cycle (e.g. "3.11.4" → "3.11"). */
function normaliseCycle(raw: string): string {
  const stripped = raw.replace(/^[>=<^~v\s]+/, '').trim();
  const bare = stripped.split(/[-+]/)[0] ?? stripped;
  const parts = bare.split('.');
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}`;
  return bare;
}

export async function pythonScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';
    const text = decode(await file.read());

    if (name === '.python-version') {
      const version = text.trim();
      if (version) {
        const cycle = normaliseCycle(version);
        artifacts.push({
          ecosystem: 'python',
          product: 'python',
          cycle,
          locations: [{ file: file.path, line: 1, raw: version }],
        });
      }
      continue;
    }

    if (name === 'Pipfile') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // [requires] section: python_version = "3.11"
        const match = line.match(/^\s*python_version\s*=\s*["']([^"']+)["']/);
        if (match && match[1]) {
          const cycle = normaliseCycle(match[1]);
          artifacts.push({
            ecosystem: 'python',
            product: 'python',
            cycle,
            locations: [{ file: file.path, line: i + 1, raw: line.trim() }],
          });
        }
      }
      continue;
    }

    if (name === 'pyproject.toml') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // requires-python = ">=3.11"
        const match = line.match(/^\s*requires-python\s*=\s*["']([^"']+)["']/);
        if (match && match[1]) {
          const cycle = normaliseCycle(match[1]);
          artifacts.push({
            ecosystem: 'python',
            product: 'python',
            cycle,
            locations: [{ file: file.path, line: i + 1, raw: line.trim() }],
          });
        }
      }
      continue;
    }

    if (name === 'runtime.txt') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = (lines[i] ?? '').trim();
        // Heroku-style: "python-3.11.4"
        const match = line.match(/^python-(\d+\.\d+(?:\.\d+)?)/i);
        if (match && match[1]) {
          const cycle = normaliseCycle(match[1]);
          artifacts.push({
            ecosystem: 'python',
            product: 'python',
            cycle,
            locations: [{ file: file.path, line: i + 1, raw: line }],
          });
        }
      }
    }
  }

  return artifacts;
}
