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
 *     "<repo>-<ref>/" folder. It is stripped automatically only when its
 *     name ends in the commit SHA from the ZIP comment, or when the caller
 *     says the bytes are a GitHub archive. Any other ZIP keeps its paths
 *     exactly; an ambiguous folder is reported by wrapper() so the caller
 *     can ask (see classifyWrapper).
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
 * The one top-level folder every path shares, when it could be a GitHub
 * wrapper, or null. GitHub wrappers are "<repo>-<ref>/" (Download ZIP) or
 * "<owner>-<repo>-<sha7>/" (API zipball), both measured, so a dot-folder
 * (".github") or a name without a hyphen is never a candidate.
 */
function candidateRoot(paths: readonly string[]): string | null {
  if (paths.length === 0) return null;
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

/** Returns the top-level folder to strip from a known GitHub archive, or null. */
export function wrapperRoot(paths: readonly string[], githubArchive: boolean): string | null {
  return githubArchive ? candidateRoot(paths) : null;
}

/**
 * What the single top-level folder of a ZIP is.
 *   - none: no candidate, or no git archive comment. Paths are kept.
 *   - github: the folder ends in "-<hex>" and that hex starts the commit SHA in
 *     the ZIP comment. GitHub names API zipballs "<owner>-<repo>-<sha7>" and
 *     commit downloads "<repo>-<sha40>"; a repository folder whose name ends in
 *     its own commit's SHA is not a realistic case.
 *   - ambiguous: a git archive comment and a hyphenated folder, but no SHA
 *     match. Both a GitHub branch or tag download ("obituario-main/") and a
 *     local `git archive` of a repository whose only top-level folder is
 *     "infra-prod/" look like this; the commit comment alone cannot tell them
 *     apart, so the caller must choose.
 */
export type WrapperVerdict =
  | { kind: 'none' }
  | { kind: 'github'; root: string }
  | { kind: 'ambiguous'; root: string };

const SHA_SUFFIX = /-([0-9a-f]{7,40})$/;

export function classifyWrapper(paths: readonly string[], commit: string | null): WrapperVerdict {
  if (commit === null) return { kind: 'none' };
  const root = candidateRoot(paths);
  if (root === null) return { kind: 'none' };
  const suffix = SHA_SUFFIX.exec(root)?.[1];
  if (suffix !== undefined && commit.startsWith(suffix)) return { kind: 'github', root };
  return { kind: 'ambiguous', root };
}

/**
 * How to treat a single top-level folder.
 *   - 'auto' (default): strip it only when classifyWrapper says 'github';
 *     an ambiguous folder is kept. Call wrapper() first to ask the user.
 *   - 'github': the bytes are a GitHub archive (GitHubArchiveLoader, or the
 *     user said so); strip any candidate folder.
 *   - 'keep': never strip; the folder is part of the repository.
 */
export type WrapperMode = 'auto' | 'github' | 'keep';

export interface ZipReaderOptions {
  wrapper?: WrapperMode;
}

export class ZipFileReader implements FileReader {
  private readonly data: Uint8Array;
  private readonly limits: ArchiveLimits;
  private readonly mode: WrapperMode;
  private listing: ListedEntry[] | null = null;

  constructor(data: Uint8Array, limits: ArchiveLimits = { ...DEFAULT_ARCHIVE_LIMITS }, options: ZipReaderOptions = {}) {
    this.data = data;
    this.limits = limits;
    this.mode = options.wrapper ?? 'auto';
  }

  /** Classifies the top-level folder from the central directory, without inflating anything. */
  wrapper(): WrapperVerdict {
    return classifyWrapper(this.entries().map(entry => entry.path), gitArchiveCommit(this.data));
  }

  private rootToStrip(paths: readonly string[]): string | null {
    if (this.mode === 'keep') return null;
    if (this.mode === 'github') return candidateRoot(paths);
    const verdict = classifyWrapper(paths, gitArchiveCommit(this.data));
    return verdict.kind === 'github' ? verdict.root : null;
  }

  async list(): Promise<FileEntry[]> {
    const { limits } = this;
    const listed = this.entries();

    const root = this.rootToStrip(listed.map(entry => entry.path));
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

  /** Pass 1, cached: validates headers and limits; nothing is inflated. */
  private entries(): ListedEntry[] {
    if (this.listing !== null) return this.listing;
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
    this.listing = listed;
    return listed;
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
