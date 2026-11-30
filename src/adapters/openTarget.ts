/**
 * Obituario – opens a scan target in Node: a local directory, a .zip archive,
 * or a public GitHub repository URL (zipball transport). Used by the CLI and
 * the MCP server. Error messages are fixed and never echo the target.
 */

import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../core/archiveLimits.js';
import { parseGitHubUrl } from '../core/githubUrl.js';
import type { FileReader } from '../core/ports.js';
import { loadGitHubArchive } from './GitHubArchiveLoader.js';
import type { FetchLike } from './githubHttp.js';
import { NodeFileReader } from './NodeFileReader.js';
import { ZipFileReader } from './ZipFileReader.js';

export interface TargetFs {
  stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; size: number }>;
  readFile(path: string): Promise<Uint8Array>;
}

export const NODE_FS: TargetFs = {
  stat: path => stat(path),
  readFile: async path => new Uint8Array(await readFile(path)),
};

/** A target that is not a directory, a .zip archive or a GitHub URL, or does not exist. */
export class TargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TargetError';
  }
}

export interface OpenedTarget {
  reader: FileReader;
  label: string;
}

export function looksLikeUrl(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) || /^(www\.)?github\.com\//i.test(target);
}

export async function openTarget(
  target: string,
  fs: TargetFs = NODE_FS,
  fetch?: FetchLike,
): Promise<OpenedTarget> {
  if (looksLikeUrl(target)) {
    const repo = parseGitHubUrl(target);
    const loaded = await loadGitHubArchive(repo, fetch === undefined ? {} : { fetch });
    const ref = repo.ref === null ? '' : ` (${repo.ref})`;
    return { reader: loaded.reader, label: `github.com/${repo.owner}/${repo.repo}${ref}` };
  }

  const path = resolve(target);
  let info: Awaited<ReturnType<TargetFs['stat']>>;
  try {
    info = await fs.stat(path);
  } catch {
    throw new TargetError('Cannot read the target: no such file or directory.');
  }
  if (info.isDirectory()) return { reader: new NodeFileReader(path), label: target };
  if (info.isFile() && /\.zip$/i.test(path)) {
    if (info.size > DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes) {
      throw new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');
    }
    return { reader: new ZipFileReader(await fs.readFile(path)), label: target };
  }
  throw new TargetError('The target must be a directory, a .zip archive or a GitHub repository URL.');
}
