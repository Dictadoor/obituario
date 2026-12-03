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

/**
 * What a completed scan found, so "nothing to report" is never confused with
 * "nothing could be checked". A scan that could not read its source fails
 * with an error instead and has no verdict.
 *   end-of-support       at least one version is confirmed past, or within a year of, its end of life
 *   no-end-of-support    at least one version has lifecycle data, and none is past or near its end of life
 *   support-unconfirmed  every version checked is unknown: no lifecycle data, so nothing is confirmed
 *   requirements-only    no version to check, only minimums or ranges (never evaluated)
 *   nothing-found        no version and no requirement in the scanned files
 * Unknown findings never count as supported. Alongside end-of-support and
 * no-end-of-support, `unconfirmedCount` says how many must be disclosed.
 */
export type ScanVerdict = 'end-of-support' | 'no-end-of-support' | 'support-unconfirmed' | 'requirements-only' | 'nothing-found';

export function scanVerdict(result: Pick<ScanResult, 'findings' | 'requirements'>): ScanVerdict {
  if (result.findings.length === 0) return result.requirements.length > 0 ? 'requirements-only' : 'nothing-found';
  if (result.findings.some(f => f.status === 'dead' || f.status === 'critical' || f.status === 'endangered')) return 'end-of-support';
  if (result.findings.every(f => f.status === 'unknown')) return 'support-unconfirmed';
  return 'no-end-of-support';
}

/** Findings whose support status could not be confirmed (no lifecycle data). */
export function unconfirmedCount(result: Pick<ScanResult, 'findings'>): number {
  return result.findings.filter(f => f.status === 'unknown').length;
}