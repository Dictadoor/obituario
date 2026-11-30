/**
 * Test helper: builds ZIP archives in memory so fixtures stay readable text.
 * Not a test file (does not match *.test.ts), so Vitest does not run it directly.
 */

import { strToU8, zipSync } from 'fflate';

/** The commit SHA used as the git archive comment in GitHub-style fixtures. */
export const FIXTURE_COMMIT = 'abc1234abc1234abc1234abc1234abc1234abc12';

/** Builds a ZIP from a map of entry name to text content. Names are stored verbatim; no comment. */
export function makeZip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files)) entries[name] = strToU8(text);
  return zipSync(entries);
}

/**
 * Sets the ZIP file comment, as `git archive` does with the commit ID.
 * Rewrites the end-of-central-directory record, which fflate writes with an empty comment.
 */
export function withComment(zip: Uint8Array, comment: string): Uint8Array {
  const bytes = strToU8(comment);
  const eocd = zip.length - 22;
  const out = new Uint8Array(zip.length + bytes.length);
  out.set(zip);
  new DataView(out.buffer).setUint16(eocd + 20, bytes.length, true);
  out.set(bytes, zip.length);
  return out;
}

/**
 * A GitHub archive as measured on 2026-11-30: every file under one wrapper
 * folder ("<owner>-<repo>-<sha>/" for the API, "<repo>-<ref>/" for Download ZIP)
 * and the commit SHA as the ZIP comment.
 */
export function makeZipball(files: Record<string, string>, root = 'octo-hello-abc1234'): Uint8Array {
  const wrapped: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) wrapped[`${root}/${name}`] = text;
  return withComment(makeZip(wrapped), FIXTURE_COMMIT);
}
