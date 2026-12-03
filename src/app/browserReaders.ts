/**
 * Obituario – FileReaders for files the user picks in the browser (FR-02, FR-03).
 *
 * Nothing is uploaded: ZIP archives and folders are read in memory here.
 * Folder files are read lazily, so only files that pass the exclusions and
 * could contain a declaration are ever opened.
 */

import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';
import { normaliseArchivePath } from '../core/archivePath.js';
import { shouldExclude } from '../core/exclusions.js';
import type { FileEntry, FileReader } from '../core/ports.js';
import { scanTargetFilter } from '../core/scanTargets.js';
import { ZipFileReader } from '../adapters/ZipFileReader.js';
import { AmbiguousZipRootError, type LocalFile, type ZipRootChoice } from './types.js';

/**
 * Reads an uploaded ZIP, refusing oversize archives before reading them.
 * Without a `root` choice, a top-level folder that may or may not be GitHub's
 * download wrapper raises AmbiguousZipRootError so the user can decide; a
 * GitHub archive whose folder ends in its commit SHA is unwrapped without asking.
 */
export async function zipReader(
  file: LocalFile,
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
  root?: ZipRootChoice,
): Promise<FileReader> {
  if (file.size > limits.maxArchiveBytes) {
    throw new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const wrapper = root === 'strip' ? 'github' : root === 'keep' ? 'keep' : 'auto';
  const reader = new ZipFileReader(data, limits, { wrapper });
  if (root === undefined) {
    const verdict = reader.wrapper();
    if (verdict.kind === 'ambiguous') throw new AmbiguousZipRootError(verdict.root);
  }
  return reader;
}

export interface FolderSelection {
  reader: FileReader;
  /** Name of the folder the user picked, from the first path segment. */
  name: string;
}

/**
 * Builds a reader over the files of a picked folder (`<input webkitdirectory>`).
 * Paths are made relative to the picked folder. Excluded paths, oversize files
 * and files no scanner reads are dropped without being opened.
 */
export function folderReader(
  files: readonly LocalFile[],
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
): FolderSelection {
  if (files.length > limits.maxEntries) {
    throw new ArchiveError('too-many-entries', 'The repository has too many entries.');
  }

  let name = '';
  let total = 0;
  const entries: FileEntry[] = [];
  // Paths relative to the picked folder; project READMEs depend on their siblings.
  const relativePath = (file: LocalFile): string => {
    const relative = normaliseArchivePath(file.webkitRelativePath || file.name);
    const slash = relative.indexOf('/');
    return slash > 0 ? relative.slice(slash + 1) : relative;
  };
  const isTarget = scanTargetFilter(files.flatMap(file => {
    try {
      return [relativePath(file)];
    } catch {
      return []; // rejected, in order, by the loop below
    }
  }));
  for (const file of files) {
    const relative = normaliseArchivePath(file.webkitRelativePath || file.name);
    const slash = relative.indexOf('/');
    if (name === '' && slash > 0) name = relative.slice(0, slash);
    const path = slash > 0 ? relative.slice(slash + 1) : relative;

    if (path === '' || file.size > limits.maxFileBytes) continue;
    if (shouldExclude(path, file.size) || !isTarget(path)) continue;

    total += file.size;
    if (total > limits.maxTotalUncompressedBytes) {
      throw new ArchiveError('uncompressed-too-large', 'The repository is larger than the allowed size.');
    }
    entries.push({ path, size: file.size, read: async () => new Uint8Array(await file.arrayBuffer()) });
  }

  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { reader: { list: async () => entries }, name };
}
