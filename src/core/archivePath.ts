/**
 * Obituario – path normalisation shared by every remote transport.
 *
 * Applied to ZIP entry names and to paths listed by the GitHub tree API.
 * Absolute paths, drive letters, NUL bytes and ".." segments are rejected,
 * never "sanitised", and the error message never contains the offending name.
 */

import { ArchiveError } from './archiveLimits.js';

/** Returns a clean forward-slash path with no "./" or empty segments, or throws 'unsafe-path'. */
export function normaliseArchivePath(name: string): string {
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
