/**
 * Obituario – I/O Port Interfaces
 * All side-effecting dependencies are hidden behind these interfaces
 * so core logic stays pure and tests stay offline.
 */

/** Provides the current wall-clock time. Inject a fixed date in tests. */
export interface Clock {
  now(): Date;
}

/** A single file entry presented to scanners. */
export interface FileEntry {
  /** Relative path from the repo root (forward slashes). */
  path: string;
  /** File size in bytes. */
  size: number;
  /** Read the raw bytes of this file. */
  read(): Promise<Uint8Array>;
}

/** Lists all candidate files in a repository source. */
export interface FileReader {
  list(): Promise<FileEntry[]>;
}

/** Minimal HTTP interface; adapters back this with fetch or test stubs. */
export interface HttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export interface HttpClient {
  /** ccept sets the Accept header (the npm registry's abbreviated document needs one). */
  get(url: string, options?: { accept?: string }): Promise<HttpResponse>;
}
