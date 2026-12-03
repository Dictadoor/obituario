/**
 * Obituario – plain-text broadsheet, shared by the CLI and the MCP server.
 */

import type { Finding, ScanResult } from './models.js';
import { sortFindings } from './report.js';

/** One line describing a finding's lifecycle: dates, support state and successor. */
export function describeFinding(finding: Pick<Finding, 'eolInfo' | 'daysUntilEol' | 'status'>, name: string, today: string): string {
  const { eolInfo, daysUntilEol } = finding;
  const parts = [name];
  if (eolInfo.eolDate !== null) {
    const when = daysUntilEol === null ? '' : daysUntilEol < 0 ? ` (${-daysUntilEol} days ago)` : ` (in ${daysUntilEol} days)`;
    parts.push(`end of life ${eolInfo.eolDate}${when}`);
  } else if (eolInfo.noEolPlanned === true) {
    parts.push('no end of life announced');
  } else if (finding.status === 'dead') {
    parts.push('end of life confirmed, date not recorded');
  } else {
    parts.push('no lifecycle data found');
  }
  const support = eolInfo.supportDate;
  if (support !== undefined && support !== null) {
    parts.push(support <= today ? `support ended ${support}` : `support until ${support}`);
  }
  if (eolInfo.extendedSupportDate !== undefined) parts.push(`extended support until ${eolInfo.extendedSupportDate}`);
  if (eolInfo.successor !== undefined) parts.push(`migrate to ${eolInfo.successor}`);
  return parts.join(' · ');
}

/** Plain-text broadsheet for terminals and MCP clients. */
export function renderText(result: ScanResult, label: string): string {
  const { byStatus, totalArtifacts, scannedAt } = result.summary;
  const out = [
    `OBITUARIO · ${scannedAt.slice(0, 10)}`,
    `Source: ${label}`,
    `${totalArtifacts} declarations: ${byStatus.dead} deceased, ${byStatus.critical} critical, ` +
      `${byStatus.endangered} endangered, ${byStatus.alive} alive, ${byStatus.unknown} unknown`,
    '',
  ];
  const today = scannedAt.slice(0, 10);
  for (const finding of sortFindings(result.findings)) {
    const name = `${finding.artifact.product} ${finding.artifact.cycle}`;
    out.push(`${finding.status.toUpperCase().padEnd(10)} ${describeFinding(finding, name, today)}`);
    out.push(`           ${finding.artifact.locations.map(l => `${l.file}:${l.line}`).join(', ')}`);
    if (finding.eolInfo.sourceUrl !== undefined) out.push(`           ${finding.eolInfo.sourceUrl}`);
  }
  if (result.findings.length === 0) out.push('No declarations found.');
  return `${out.join('\n')}\n`;
}
