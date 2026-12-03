/**
 * .tool-versions scanner (asdf, also read by mise).
 *
 * Each line is "<tool> <version> [fallback ...]". The first version is the one
 * the tool selects, so only it is reported. Comments ("#") are ignored, and
 * non-release values ("system", "latest", "ref:...", "path:...", "lts") are
 * skipped. Covered tools: nodejs (or node), python and php.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Ecosystem, Requirement } from '../models.js';
import { fromVersionFile } from '../versionConstraint.js';

const DECODER = new TextDecoder();

/** asdf plugin name → (ecosystem, endoflife.date product). */
const TOOLS: Readonly<Record<string, { ecosystem: Ecosystem; product: string }>> = {
  nodejs: { ecosystem: 'nodejs', product: 'nodejs' },
  node: { ecosystem: 'nodejs', product: 'nodejs' },
  python: { ecosystem: 'python', product: 'python' },
  php: { ecosystem: 'php', product: 'php' },
};

export async function toolVersionsScanner(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const found: Array<Artifact | Requirement> = [];
  for (const file of files) {
    if ((file.path.split('/').pop() ?? '') !== '.tool-versions') continue;
    const lines = DECODER.decode(await file.read()).split(/\r?\n/);
    lines.forEach((text, i) => {
      const content = text.replace(/#.*$/, '').trim();
      const [tool, version] = content.split(/\s+/);
      if (tool === undefined || version === undefined) return;
      const target = TOOLS[tool.toLowerCase()];
      if (target === undefined) return;
      const evidence = fromVersionFile(target.ecosystem, target.product, version, { file: file.path, line: i + 1, raw: content });
      if (evidence !== null) found.push(evidence);
    });
  }
  return found;
}
