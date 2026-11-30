/**
 * Obituario – .NET cycle naming.
 *
 * endoflife.date names .NET 5 and later by major version ("8", "10") and
 * .NET Core by major.minor ("3.1"). Measured on 2026-11-29: /api/dotnet/8.0.json
 * answers 404 while /api/dotnet/8.json answers 200.
 */

/** Maps "8.0", "8.0.100" or "8" to "8"; "3.1" or "3.1.426" to "3.1". Returns null otherwise. */
export function dotnetCycle(version: string): string | null {
  const pair = /^(\d+)\.(\d+)/.exec(version);
  if (pair?.[1] !== undefined && pair[2] !== undefined) {
    return Number(pair[1]) >= 5 ? pair[1] : `${pair[1]}.${pair[2]}`;
  }
  const major = /^(\d+)$/.exec(version);
  if (major?.[1] !== undefined && Number(major[1]) >= 5) return major[1];
  return null;
}
