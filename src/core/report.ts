/**
 * Obituario – presentation-neutral ordering shared by the UI and the CLI.
 */

import type { EolStatus, Finding, ScanResult } from './models.js';

/** Most urgent first. Unknown sits before alive: it still needs a human to check. */
export const STATUS_ORDER: readonly EolStatus[] = ['dead', 'critical', 'endangered', 'unknown', 'alive'];

function compareDays(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function label(f: Finding): string {
  return `${f.artifact.product} ${f.artifact.cycle} ${f.artifact.ecosystem}`;
}

/** Status order, then soonest (or longest past) end of life, then name. Does not mutate the input. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
      compareDays(a.daysUntilEol, b.daysUntilEol) ||
      label(a).localeCompare(label(b)),
  );
}

/** True when the result contains a dead or critical finding (CLI exit code 1, NFR-10). */
export function hasDeathNotices(result: ScanResult): boolean {
  return result.summary.byStatus.dead + result.summary.byStatus.critical > 0;
}
