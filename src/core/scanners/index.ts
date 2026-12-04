/**
 * Obituario – Scanner Registry
 * Runs all scanners over the filtered file list and returns raw artifacts.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Requirement } from '../models.js';
import { nodeScanner } from './nodeScanner.js';
import { pythonScanner } from './pythonScanner.js';
import { goScanner } from './goScanner.js';
import { rubyScanner } from './rubyScanner.js';
import { dotnetScanner } from './dotnetScanner.js';
import { dockerScanner } from './dockerScanner.js';
import { actionsScanner } from './actionsScanner.js';
import { lambdaScanner } from './lambdaScanner.js';
import { aiModelScanner } from './aiModelScanner.js';
import { phpScanner } from './phpScanner.js';
import { toolVersionsScanner } from './toolVersionsScanner.js';
import { readmeScanner } from './readmeScanner.js';
import { npmLockScanner } from './npmLockScanner.js';

/**
 * A scanner returns artifacts (a version with one release cycle) and, for
 * constraints that admit several cycles, requirements.
 */
export type ScannerFn = (files: FileEntry[]) => Promise<Array<Artifact | Requirement>>;

/** All registered scanner functions. */
export const ALL_SCANNERS: ScannerFn[] = [
  nodeScanner,
  pythonScanner,
  goScanner,
  rubyScanner,
  dotnetScanner,
  dockerScanner,
  actionsScanner,
  lambdaScanner,
  aiModelScanner,
  phpScanner,
  toolVersionsScanner,
  readmeScanner,
  npmLockScanner,
];

/**
 * Runs every scanner against the provided file list and flattens the results.
 * Scanners run sequentially to avoid racing over shared decoder state.
 */
export async function runAllScanners(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const all: Array<Artifact | Requirement> = [];
  for (const scanner of ALL_SCANNERS) {
    const found = await scanner(files);
    all.push(...found);
  }
  return all;
}
