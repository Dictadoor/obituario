/**
 * Obituario – ZIP FileReader (FR-02, Phase B).
 *
 * Presents the files of a ZIP archive (uploaded by the user or downloaded
 * from GitHub) as FileEntry objects. Works in browsers and Node.
 *
 * Safety:
 *   - Pass 1 reads only the ZIP central directory (nothing is inflated) and
 *     enforces entry-count and declared-size limits, and path safety.
 *   - Pass 2 inflates only files that are within the per-file limit and not
 *     excluded by path, so skipped content never reaches memory.
 *   - fflate caps each entry's output at its declared size, so a header that
 *     understates the real size cannot expand past the limits checked in pass 1.
 *   - Entry names are normalised; absolute paths, drive letters and ".."
 *     segments are rejected rather than sanitised.
 *   - GitHub zipballs wrap everything in one "<owner>-<repo>-<sha>/" folder.
 *     That single common root is stripped so paths match the repository.
 */

import { unzipSync, type UnzipFileInfo } from 'fflate';
import type { FileEntry, FileReader } from '../core/ports.js';
import { shouldExclude } from '../core/exclusions.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';

interface ListedEntry {
  /** Name exactly as stored in the ZIP. */
  rawName: string;
  /** Normalised path with forward slashes and no leading "./". */
  path: string;
  originalSize: number;
}

function normaliseName(name: string): string {
  const forward = name.replace(/\\/g, '/');
  if (forward.startsWith('/') || /^[A-Za-z]:/.test(forward) || forward.includes('\0')) {
    throw new ArchiveError('unsafe-path', 'The archive contains an unsafe file path.');
  }
  const parts = forward.split('/').filter(part => part !== '' && part !== '.');
  if (parts.some(part => part === '..')) {
    throw new ArchiveError('unsafe-path', 'The archive contains an unsafe file path.');
  }
  return parts.join('/');
}

/** Returns the single top-level folder shared by every file, or null. */
function commonRoot(paths: string[]): string | null {
  if (paths.length === 0) return null;
  let root: string | null = null;
  for (const path of paths) {
    const slash = path.indexOf('/');
    if (slash === -1) return null;
    const first = path.slice(0, slash);
    if (root === null) root = first;
    else if (root !== first) return null;
  }
  return root;
}

export class ZipFileReader implements FileReader {
  private readonly data: Uint8Array;
  private readonly limits: ArchiveLimits;

  constructor(data: Uint8Array, limits: ArchiveLimits = { ...DEFAULT_ARCHIVE_LIMITS }) {
    this.data = data;
    this.limits = limits;
  }

  async list(): Promise<FileEntry[]> {
    const { limits } = this;
    if (this.data.length > limits.maxArchiveBytes) {
      throw new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');
    }

    // Pass 1: validate headers only. Returning false means nothing is inflated.
    const listed: ListedEntry[] = [];
    let entryCount = 0;
    let declaredTotal = 0;
    this.unzip(info => {
      entryCount += 1;
      if (entryCount > limits.maxEntries) {
        throw new ArchiveError('too-many-entries', 'The archive has too many entries.');
      }
      declaredTotal += info.originalSize;
      if (declaredTotal > limits.maxTotalUncompressedBytes) {
        throw new ArchiveError('uncompressed-too-large', 'The archive expands to more than the allowed size.');
      }
      const path = normaliseName(info.name);
      if (info.name.endsWith('/') || path === '') return false;
      listed.push({ rawName: info.name, path, originalSize: info.originalSize });
      return false;
    });

    const root = commonRoot(listed.map(entry => entry.path));
    const strip = root === null ? 0 : root.length + 1;
    const selected = new Map<string, string>();
    for (const entry of listed) {
      const path = entry.path.slice(strip);
      if (path === '' || entry.originalSize > limits.maxFileBytes) continue;
      if (shouldExclude(path, entry.originalSize)) continue;
      selected.set(entry.rawName, path);
    }

    // Pass 2: inflate only the selected entries.
    const files = this.unzip(info => selected.has(info.name));
    const result: FileEntry[] = [];
    for (const [rawName, path] of selected) {
      const bytes = files[rawName];
      if (bytes === undefined) continue;
      result.push({ path, size: bytes.length, read: async () => bytes });
    }
    return result.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }

  private unzip(filter: (info: UnzipFileInfo) => boolean): Record<string, Uint8Array> {
    try {
      return unzipSync(this.data, { filter });
    } catch (error) {
      if (error instanceof ArchiveError) throw error;
      throw new ArchiveError('invalid-zip', 'The file is not a valid ZIP archive.');
    }
  }
}
