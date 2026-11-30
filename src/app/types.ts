/**
 * Obituario – types shared by the UI and its scan services.
 */

import type { ScanResult } from '../core/models.js';

/** What the UI is waiting on, for the live status line. */
export type Phase = 'fetching' | 'reading' | 'consulting';

export type SourceInfo =
  /** `ref` is the branch, tag or SHA the user asked for (null for the default branch); `commitSha` is what it resolved to. */
  | { kind: 'github'; owner: string; repo: string; ref: string | null; commitSha: string; files: number }
  | { kind: 'zip'; name: string }
  | { kind: 'folder'; name: string }
  | { kind: 'demo'; name: string; recordedOn: string };

export interface ScanOutcome {
  result: ScanResult;
  source: SourceInfo;
}

/** The parts of a browser File the scanners need. Plain objects work in tests. */
export interface LocalFile {
  readonly name: string;
  readonly size: number;
  readonly webkitRelativePath?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/**
 * The user's answer for a ZIP whose files share one top-level folder that may
 * be GitHub's download wrapper: 'strip' it, or 'keep' it as a repository folder.
 */
export type ZipRootChoice = 'strip' | 'keep';

/** Thrown by `zip()` without a choice when the top-level folder is ambiguous; the UI asks and retries. */
export class AmbiguousZipRootError extends Error {
  readonly root: string;
  constructor(root: string) {
    super('The ZIP has one top-level folder that may be a GitHub download wrapper.');
    this.name = 'AmbiguousZipRootError';
    this.root = root;
  }
}

export interface ScanServices {
  github(url: string, onPhase: (phase: Phase) => void): Promise<ScanOutcome>;
  zip(file: LocalFile, onPhase: (phase: Phase) => void, root?: ZipRootChoice): Promise<ScanOutcome>;
  folder(files: readonly LocalFile[], onPhase: (phase: Phase) => void): Promise<ScanOutcome>;
  demo(): Promise<ScanOutcome>;
}
