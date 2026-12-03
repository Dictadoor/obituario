/**
 * Python version scanner.
 * Detects:
 *   .python-version                      a declared version; the first entry wins, as in pyenv.
 *                                        "system" and non-CPython names (pypy3.10, miniconda3) are skipped
 *   Pipfile python_version / python_full_version   the version Pipenv creates the environment with
 *   runtime.txt (python-X.Y.Z)           the Heroku-style runtime pin
 *   pyproject.toml requires-python       a requirement: a single cycle ("==3.11.*") is looked up,
 *                                        a range (">=3.11") is kept as a requirement and never evaluated
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Requirement } from '../models.js';
import { fromConstraint, fromVersionFile } from '../versionConstraint.js';
import { firstValueLine } from './nodeScanner.js';

const DECODER = new TextDecoder();

export async function pythonScanner(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const found: Array<Artifact | Requirement> = [];
  const push = (evidence: Artifact | Requirement | null) => {
    if (evidence !== null) found.push(evidence);
  };

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';
    if (name !== '.python-version' && name !== 'Pipfile' && name !== 'pyproject.toml' && name !== 'runtime.txt') continue;
    const text = DECODER.decode(await file.read());

    if (name === '.python-version') {
      const first = firstValueLine(text);
      if (first !== null) push(fromVersionFile('python', 'python', first.value, { file: file.path, line: first.line, raw: first.value }));
      continue;
    }

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const location = { file: file.path, line: i + 1, raw: line.trim() };

      if (name === 'Pipfile') {
        // [requires] python_version = "3.11" or python_full_version = "3.11.4"
        const match = /^\s*python_(?:full_)?version\s*=\s*["']([^"']+)["']/.exec(line);
        if (match?.[1] !== undefined) push(fromVersionFile('python', 'python', match[1].trim(), location));
      } else if (name === 'pyproject.toml') {
        // requires-python = ">=3.11"
        const match = /^\s*requires-python\s*=\s*["']([^"']+)["']/.exec(line);
        if (match?.[1] !== undefined) push(fromConstraint('python', 'python', match[1], { ...location, evidence: 'requirement' }));
      } else {
        // runtime.txt, Heroku-style: "python-3.11.4"
        const match = /^\s*python-(\d+\.\d+(?:\.\d+)?)/i.exec(line);
        if (match?.[1] !== undefined) push(fromVersionFile('python', 'python', match[1], { ...location, raw: line.trim() }));
      }
    }
  }

  return found;
}
