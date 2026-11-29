/**
 * Obituario – Hook Context Path Reader
 *
 * When the IDE PostFileSave hook fires it may pass the saved file path in one
 * of several JSON shapes. This module normalises all of them to a plain string.
 *
 * Supported shapes (checked in order):
 *   { file_path: "/abs/path" }         ← snake_case
 *   { filePath: "/abs/path" }          ← camelCase
 *   { path: "/abs/path" }              ← short form
 *   { file: "/abs/path" }              ← Kiro hook minimal form
 *   { event: { file_path: "..." } }    ← nested under "event"
 *   { payload: { filePath: "..." } }   ← nested under "payload"
 *   { data: { path: "..." } }          ← nested under "data"
 *   "/abs/path"                        ← bare string JSON
 *
 * Returns null when the input is not parseable or no path field is found.
 */

/** Attempts to extract a string value from several known key names on a plain object. */
function extractFromObject(obj: Record<string, unknown>): string | null {
  for (const key of ['file_path', 'filePath', 'path', 'file']) {
    const val = obj[key];
    if (typeof val === 'string' && val.length > 0) return val;
  }
  // Try one level of nesting under "event", "payload", "data"
  for (const wrapper of ['event', 'payload', 'data']) {
    const nested = obj[wrapper];
    if (typeof nested === 'object' && nested !== null && !Array.isArray(nested)) {
      const found = extractFromObject(nested as Record<string, unknown>);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Parses a JSON string from a PostFileSave hook context and returns the
 * file path it describes, or null when no path can be determined.
 *
 * @param json  Raw JSON string from the hook context payload.
 */
export function readHookFilePath(json: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  if (typeof parsed === 'string') return parsed.length > 0 ? parsed : null;

  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    return extractFromObject(parsed as Record<string, unknown>);
  }

  return null;
}
