/**
 * Default FileReader implementation for Node.js local directories.
 * Uses fs/promises to walk a directory tree and present FileEntry objects.
 *
 * Excluded directories (node_modules, .git, vendor, ...) are skipped during the
 * walk, so their contents are never listed or stat'ed. Symbolic links are not
 * followed: only regular files and real directories are visited.
 */

import { readdir, stat, readFile } from 'fs/promises';
import { join, relative } from 'path';
import type { FileReader, FileEntry } from '../core/ports.js';
import { isExcludedDirName } from '../core/exclusions.js';

async function walk(dir: string, root: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  const items = await readdir(dir, { withFileTypes: true });

  for (const item of items) {
    const absPath = join(dir, item.name);
    if (item.isDirectory()) {
      if (isExcludedDirName(item.name)) continue;
      const sub = await walk(absPath, root);
      entries.push(...sub);
    } else if (item.isFile()) {
      const relPath = relative(root, absPath).replace(/\\/g, '/');
      const info = await stat(absPath);
      entries.push({
        path: relPath,
        size: info.size,
        read: async () => {
          const buf = await readFile(absPath);
          return new Uint8Array(buf);
        },
      });
    }
  }

  return entries;
}

export class NodeFileReader implements FileReader {
  constructor(private readonly rootDir: string) {}

  async list(): Promise<FileEntry[]> {
    return walk(this.rootDir, this.rootDir);
  }
}
