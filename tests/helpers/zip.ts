/**
 * Test helper: builds ZIP archives in memory so fixtures stay readable text.
 * Not a test file (does not match *.test.ts), so Vitest does not run it directly.
 */

import { strToU8, zipSync } from 'fflate';

/** Builds a ZIP from a map of entry name to text content. Names are stored verbatim. */
export function makeZip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files)) entries[name] = strToU8(text);
  return zipSync(entries);
}

/** A GitHub-style zipball: every file lives under one "<owner>-<repo>-<sha>/" folder. */
export function makeZipball(files: Record<string, string>, root = 'octo-hello-abc1234'): Uint8Array {
  const wrapped: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) wrapped[`${root}/${name}`] = text;
  return makeZip(wrapped);
}
