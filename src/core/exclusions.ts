/**
 * Obituario – File Exclusion Rules
 * Implements FR-30 through FR-34.
 */

/** Directories that are always skipped (matched as path segments). */
const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '__pycache__',
  '.venv',
  'vendor',
  'coverage',
  '.nyc_output',
]);

/**
 * Exact filenames that are always skipped (lockfiles). package-lock.json is not
 * among them: the npm scanner reads it for resolved direct dependencies.
 */
const EXCLUDED_FILENAMES = new Set([
  'yarn.lock',
  'pnpm-lock.yaml',
  'poetry.lock',
  'Pipfile.lock',
  'Gemfile.lock',
  'go.sum',
]);

/** True for a directory name that is never scanned (FR-30). Lets readers skip it without listing it. */
export function isExcludedDirName(name: string): boolean {
  return EXCLUDED_DIRS.has(name);
}

/** Maximum file size in bytes (1 MB). */
const MAX_FILE_BYTES = 1_048_576;

/** Number of leading bytes checked for null bytes (binary detection). */
const BINARY_PROBE_BYTES = 8192;

/**
 * Returns true when the file at `filePath` should be skipped.
 *
 * @param filePath  Relative path with forward slashes (e.g. "src/app/index.ts").
 * @param size      File size in bytes.
 * @param headBytes Optional first bytes of the file for binary detection.
 *                  Pass undefined to skip the binary check (e.g. when size alone suffices).
 */
export function shouldExclude(
  filePath: string,
  size: number,
  headBytes?: Uint8Array,
): boolean {
  // FR-34: skip oversized files
  if (size > MAX_FILE_BYTES) return true;

  const segments = filePath.split('/');
  const filename = segments[segments.length - 1] ?? '';

  // FR-30: skip excluded directory segments anywhere in the path
  for (const segment of segments.slice(0, -1)) {
    if (EXCLUDED_DIRS.has(segment)) return true;
  }

  // FR-31: skip lockfiles by exact filename
  if (EXCLUDED_FILENAMES.has(filename)) return true;

  // FR-32: skip minified JS/CSS
  if (filename.endsWith('.min.js') || filename.endsWith('.min.css')) return true;

  // FR-33: skip binary files (null byte in first 8 KB)
  if (headBytes !== undefined) {
    const probe = headBytes.subarray(0, BINARY_PROBE_BYTES);
    for (let i = 0; i < probe.length; i++) {
      if (probe[i] === 0) return true;
    }
  }

  return false;
}
