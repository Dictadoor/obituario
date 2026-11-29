/**
 * Obituario – archive limits and typed errors (Phase B).
 *
 * The limits bound memory and CPU for untrusted ZIP input, both for uploaded
 * archives and for GitHub zipballs. They are checked from ZIP headers before
 * any entry is inflated, and the download itself is capped while streaming.
 */

export interface ArchiveLimits {
  /** Maximum size of the compressed archive in bytes. */
  maxArchiveBytes: number;
  /** Maximum number of entries (files and directories) in the archive. */
  maxEntries: number;
  /** Maximum declared uncompressed size of all entries combined, in bytes. */
  maxTotalUncompressedBytes: number;
  /** Entries larger than this are skipped, not scanned (FR-34). */
  maxFileBytes: number;
}

export const DEFAULT_ARCHIVE_LIMITS: Readonly<ArchiveLimits> = {
  maxArchiveBytes: 50 * 1024 * 1024,
  maxEntries: 20_000,
  maxTotalUncompressedBytes: 100 * 1024 * 1024,
  maxFileBytes: 1_048_576,
};

export type ArchiveErrorCode =
  | 'invalid-zip'
  | 'unsafe-path'
  | 'archive-too-large'
  | 'too-many-entries'
  | 'uncompressed-too-large'
  | 'tree-truncated'
  | 'invalid-response'
  | 'not-found'
  | 'rate-limited'
  | 'http-error'
  | 'network'
  | 'timeout';

/** Error raised for any archive or download problem. Messages never contain URLs or credentials. */
export class ArchiveError extends Error {
  readonly code: ArchiveErrorCode;
  /** ISO timestamp at which a rate limit resets, when GitHub reported it. */
  readonly resetAt?: string;
  readonly status?: number;

  constructor(code: ArchiveErrorCode, message: string, extra: { resetAt?: string; status?: number } = {}) {
    super(message);
    this.name = 'ArchiveError';
    this.code = code;
    if (extra.resetAt !== undefined) this.resetAt = extra.resetAt;
    if (extra.status !== undefined) this.status = extra.status;
  }
}
