/**
 * Obituario – plain-text broadsheet, shared by the CLI and the MCP server.
 */

import type { EvidenceKind, Finding, Location, ScanResult } from './models.js';
import { scanVerdict, sortFindings, unconfirmedCount } from './report.js';
import { TIER_RECEIVES } from './migrationPlan.js';

const EVIDENCE_LABEL: Readonly<Record<EvidenceKind, string>> = {
  requirement: 'version requirement',
  platform: 'Composer platform target',
  documented: 'documented requirement',
  lockfile: 'resolved in lockfile',
};

/** "file:line", with the kind of evidence when it is not a declared version. */
export function describeLocation(location: Location): string {
  const where = `${location.file}:${location.line}`;
  return location.evidence === undefined ? where : `${where} (${EVIDENCE_LABEL[location.evidence]})`;
}

/** One line describing a finding's lifecycle: dates, support state and successor. */
export function describeFinding(finding: Pick<Finding, 'eolInfo' | 'daysUntilEol' | 'status'>, name: string, today: string): string {
  const { eolInfo, daysUntilEol } = finding;
  const parts = [name];
  const policy = eolInfo.supportPolicy;
  if (policy !== undefined) {
    parts.push(policy.tier === 'unsupported'
      ? `no longer supported under ${policy.publisher}'s release policy (${policy.line} line)`
      : `supported under ${policy.publisher}'s release policy: ${TIER_RECEIVES[policy.tier]} (${policy.line} line), no end-of-life date published`);
  } else if (eolInfo.eolDate !== null) {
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
    out.push(`           ${finding.artifact.locations.map(describeLocation).join(', ')}`);
    if (finding.eolInfo.sourceUrl !== undefined) out.push(`           ${finding.eolInfo.sourceUrl}`);
  }
  if (result.requirements.length > 0) {
    out.push('', 'Requirements (a minimum or a range, not an installed version; no end of life is evaluated):');
    for (const requirement of result.requirements) {
      const written = requirement.asWritten === true ? ' (as written, not interpreted)' : '';
      out.push(`REQUIRES   ${requirement.product} ${requirement.constraint}${written}`);
      out.push(`           ${requirement.locations.map(describeLocation).join(', ')}`);
    }
  }
  if (result.supportUnconfirmed.length > 0) {
    out.push('', 'Support unconfirmed (no reliable lifecycle data; not evaluated):');
    for (const pkg of result.supportUnconfirmed) {
      out.push(`UNCONFIRMED ${pkg.product} ${pkg.cycle}  ${pkg.locations.map(describeLocation).join(', ')}`);
    }
  }
  if (nodeRuntimeUnknown(result)) out.push('', 'Node.js runtime: the installed version is unknown. No scanned file declares it.');
  const verdict = scanVerdict(result);
  const unknown = unconfirmedCount(result);
  if (verdict === 'nothing-found') out.push('No declarations found.');
  else if (verdict === 'requirements-only') out.push('', 'Only requirements were found: no installed version to check.');
  else if (verdict === 'support-unconfirmed') out.push('', 'Support status could not be confirmed: no lifecycle data was found for any version checked.');
  else if (verdict === 'no-end-of-support') {
    out.push('', unknown === 0 && result.supportUnconfirmed.length === 0
      ? 'No version checked is past or within a year of its end of life.'
      : 'No version with lifecycle data is past or within a year of its end of life.');
  }
  if ((verdict === 'end-of-support' || verdict === 'no-end-of-support') && unknown > 0) {
    out.push(`Support status could not be confirmed for ${unknown} ${unknown === 1 ? 'version' : 'versions'}: no lifecycle data was found.`);
  }
  return `${out.join('\n')}\n`;
}

/**
 * True when npm packages were found but nothing declares the Node.js version the project
 * runs on: no Node.js finding or requirement, from any file (a Dockerfile counts).
 */
export function nodeRuntimeUnknown(result: Pick<ScanResult, 'findings' | 'requirements' | 'supportUnconfirmed'>): boolean {
  const npm = result.supportUnconfirmed.length > 0 || result.findings.some(f => f.artifact.ecosystem === 'npm');
  if (!npm) return false;
  return !result.findings.some(f => f.artifact.product === 'nodejs') && !result.requirements.some(r => r.product === 'nodejs');
}
