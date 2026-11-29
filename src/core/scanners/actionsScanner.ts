/**
 * GitHub Actions scanner.
 * Detects: runs-on labels (ubuntu-22.04, windows-2022, macos-13, etc.)
 *          and action uses: pins (actions/checkout@v3, etc.)
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';

const DECODER = new TextDecoder();

/** Maps a runner label to (product, cycle). */
function parseRunner(label: string): { product: string; cycle: string } | null {
  // ubuntu-22.04, ubuntu-latest (skip latest)
  const ubuntu = label.match(/^ubuntu-(\d{2}\.\d{2})$/i);
  if (ubuntu && ubuntu[1]) return { product: 'ubuntu', cycle: ubuntu[1] };

  // windows-2019, windows-2022
  const windows = label.match(/^windows-(\d{4})$/i);
  if (windows && windows[1]) return { product: 'windows-server', cycle: windows[1] };

  // macos-12, macos-13, macos-14
  const macos = label.match(/^macos-(\d+)$/i);
  if (macos && macos[1]) return { product: 'macos', cycle: macos[1] };

  return null;
}

/** Maps an action `uses:` pin to (product, cycle). Currently tracks GitHub-hosted actions. */
function parseAction(uses: string): { product: string; cycle: string } | null {
  // e.g. actions/checkout@v3  →  product="actions/checkout", cycle="3"
  const match = uses.match(/^([^@]+)@v?(\d+(?:\.\d+)?)$/);
  if (!match || !match[1] || !match[2]) return null;
  return { product: match[1], cycle: match[2] };
}

export async function actionsScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    // Only .github/workflows/*.yml or .yaml
    if (
      !file.path.includes('.github/workflows/') ||
      (!file.path.endsWith('.yml') && !file.path.endsWith('.yaml'))
    ) {
      continue;
    }

    const text = DECODER.decode(await file.read());
    const lines = text.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';

      // runs-on: ubuntu-22.04  or  runs-on: [ubuntu-22.04]
      const runsOn = line.match(/^\s*runs-on:\s*["']?([^\s"'[\]]+)["']?/);
      if (runsOn && runsOn[1]) {
        const parsed = parseRunner(runsOn[1]);
        if (parsed) {
          const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
          artifacts.push({ ecosystem: 'github-actions', product: parsed.product, cycle: parsed.cycle, locations: [loc] });
        }
      }

      // uses: actions/checkout@v4
      // Steps are YAML list items, so allow an optional "- " before the key.
      const uses = line.match(/^\s*(?:-\s+)?uses:\s*["']?(\S+?)["']?\s*$/);
      if (uses && uses[1]) {
        const parsed = parseAction(uses[1]);
        if (parsed) {
          const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
          artifacts.push({ ecosystem: 'github-actions', product: parsed.product, cycle: parsed.cycle, locations: [loc] });
        }
      }
    }
  }

  return artifacts;
}
