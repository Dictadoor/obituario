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
 *   - GitHub archives wrap everything in one "<owner>-<repo>-<sha>/" or
 *     "<repo>-<ref>/" folder, which is stripped so paths match the repository.
 *     Any other ZIP keeps its paths exactly (see wrapperRoot).
 */

import { unzipSync, type UnzipFileInfo } from 'fflate';
import type { FileEntry, FileReader } from '../core/ports.js';
import { shouldExclude } from '../core/exclusions.js';
import { normaliseArchivePath } from '../core/archivePath.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS, type ArchiveLimits } from '../core/archiveLimits.js';

interface ListedEntry {
  /** Name exactly as stored in the ZIP. */
  rawName: string;
  /** Normalised path with forward slashes and no leading "./". */
  path: string;
  originalSize: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const EOCD_SIZE = 22;
const COMMIT_ID = /^[0-9a-f]{40}$/;

/**
 * The commit ID that `git archive` stores as the ZIP file comment, or null.
 * GitHub builds every repository archive with git archive. Measured on
 * 2026-11-30: github.com/…/archive/refs/heads/main.zip and the API zipball
 * both carry the 40-hex commit SHA as their comment.
 */
export function gitArchiveCommit(data: Uint8Array): string | null {
  const last = data.length - EOCD_SIZE;
  const first = Math.max(0, last - 0xffff);
  for (let i = last; i >= first; i -= 1) {
    if (data[i] !== 0x50 || data[i + 1] !== 0x4b || data[i + 2] !== 0x05 || data[i + 3] !== 0x06) continue;
    const view = new DataView(data.buffer, data.byteOffset + i, EOCD_SIZE);
    if (view.getUint32(0, true) !== EOCD_SIGNATURE) continue;
    const length = view.getUint16(20, true);
    // The comment must end exactly at the end of the file, or this is not the real record.
    if (i + EOCD_SIZE + length !== data.length) continue;
    const comment = new TextDecoder().decode(data.subarray(i + EOCD_SIZE, i + EOCD_SIZE + length));
    return COMMIT_ID.test(comment) ? comment : null;
  }
  return null;
}

/**
 * Returns the top-level folder to strip, or null. Only a GitHub-generated
 * archive has a wrapper: "<repo>-<ref>/" from Download ZIP or
 * "<owner>-<repo>-<sha>/" from the API (both measured). In any other ZIP the
 * top-level folder is part of the repository ("infra/Dockerfile" stays
 * "infra/Dockerfile"). Even in a GitHub archive a dot-folder (".github") or a
 * name without the hyphen GitHub always uses is never stripped.
 */
export function wrapperRoot(paths: readonly string[], githubArchive: boolean): string | null {
  if (!githubArchive || paths.length === 0) return null;
  let root: string | null = null;
  for (const path of paths) {
    const slash = path.indexOf('/');
    if (slash === -1) return null;
    const first = path.slice(0, slash);
    if (root === null) root = first;
    else if (root !== first) return null;
  }
  return root !== null && !root.startsWith('.') && root.includes('-') ? root : null;
}

export interface ZipReaderOptions {
  /**
   * 'auto' (default): strip a wrapper only when the archive is GitHub-generated
   * (git archive commit comment). 'github': the caller knows the bytes are a
   * GitHub zipball, as GitHubArchiveLoader does.
   */
  wrapper?: 'auto' | 'github';
}

export class ZipFileReader implements FileReader {
  private readonly data: Uint8Array;
  private readonly limits: ArchiveLimits;
  private readonly githubArchive: boolean;

  constructor(data: Uint8Array, limits: ArchiveLimits = { ...DEFAULT_ARCHIVE_LIMITS }, options: ZipReaderOptions = {}) {
    this.data = data;
    this.limits = limits;
    this.githubArchive = options.wrapper === 'github' || gitArchiveCommit(data) !== null;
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
      const path = normaliseArchivePath(info.name);
      if (info.name.endsWith('/') || path === '') return false;
      listed.push({ rawName: info.name, path, originalSize: info.originalSize });
      return false;
    });

    const root = wrapperRoot(listed.map(entry => entry.path), this.githubArchive);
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
