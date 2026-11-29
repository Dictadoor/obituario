/**
 * Obituario – Scanner Registry
 * Runs all scanners over the filtered file list and returns raw artifacts.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact } from '../models.js';
import { nodeScanner } from './nodeScanner.js';
import { pythonScanner } from './pythonScanner.js';
import { goScanner } from './goScanner.js';
import { rubyScanner } from './rubyScanner.js';
import { dotnetScanner } from './dotnetScanner.js';
import { dockerScanner } from './dockerScanner.js';
import { actionsScanner } from './actionsScanner.js';
import { lambdaScanner } from './lambdaScanner.js';
import { aiModelScanner } from './aiModelScanner.js';

export type ScannerFn = (files: FileEntry[]) => Promise<Artifact[]>;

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
];

/**
 * Runs every scanner against the provided file list and flattens the results.
 * Scanners run sequentially to avoid racing over shared decoder state.
 */
export async function runAllScanners(files: FileEntry[]): Promise<Artifact[]> {
  const all: Artifact[] = [];
  for (const scanner of ALL_SCANNERS) {
    const found = await scanner(files);
    all.push(...found);
  }
  return all;
}
