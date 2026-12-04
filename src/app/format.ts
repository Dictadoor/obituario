/**
 * Obituario – formatting helpers for the UI. Pure functions; tested in Node.
 */

import { ArchiveError } from '../core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../core/githubUrl.js';
import type { Finding, Location, Requirement } from '../core/models.js';
import type { Locale, Messages } from './i18n.js';
import type { SourceInfo } from './types.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Formats an ISO date ("2025-04-30") as a long date in UTC, so it never shifts by a day. */
export function formatDate(iso: string, locale: Locale): string {
  if (!ISO_DATE.test(iso)) return iso;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

export function formatDateTime(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** Today's date (UTC) as YYYY-MM-DD. */
export function isoDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** The countdown line on a notice. */
export function countdown(finding: Finding, m: Messages): string {
  // A published policy without dates (Vite): its tier, never a countdown.
  const policy = finding.eolInfo.supportPolicy;
  if (policy !== undefined) return m.policy.tier[policy.tier];
  if (finding.status === 'unknown') return m.countdown.noData;
  if (finding.eolInfo.noEolPlanned === true) return m.countdown.noEolPlanned;
  const days = finding.daysUntilEol;
  if (days === null) return finding.status === 'dead' ? m.countdown.deadUndated : m.countdown.noData;
  if (days < 0) return m.countdown.diedAgo(-days);
  if (days === 0) return m.countdown.today;
  return m.countdown.remain(days);
}

/** True when the notice counts down to an end of life that is today or still ahead. */
export function isUpcoming(finding: Finding): boolean {
  return finding.status !== 'dead' && finding.status !== 'unknown' && finding.daysUntilEol !== null && finding.daysUntilEol >= 0;
}

/**
 * The edition's lead story: the soonest upcoming end of life, or null when
 * nothing is counting down. Ties go to the name, so the choice is stable.
 * Expired versions are never the lead; they get stamps instead.
 */
export function leadFinding(findings: readonly Finding[]): Finding | null {
  let lead: Finding | null = null;
  for (const finding of findings) {
    if (!isUpcoming(finding)) continue;
    if (lead === null) {
      lead = finding;
      continue;
    }
    const days = finding.daysUntilEol as number;
    const leadDays = lead.daysUntilEol as number;
    if (days < leadDays || (days === leadDays && findingId(finding) < findingId(lead))) lead = finding;
  }
  return lead;
}

/** Heading of a notice, for example "nodejs 18" or "aws-lambda nodejs18.x". */
export function findingName(finding: Finding): string {
  return `${finding.artifact.product} ${finding.artifact.cycle}`;
}

/** Display names for products that appear as requirements; others show their slug. */
const PRODUCT_NAMES: Readonly<Record<string, string>> = {
  php: 'PHP',
  mysql: 'MySQL',
  mariadb: 'MariaDB',
  nodejs: 'Node.js',
  python: 'Python',
};

/** Heading of a requirement: "PHP 8.0 or later" for a plain minimum, else the constraint as kept. */
export function requirementName(requirement: Requirement, m: Messages): string {
  const name = PRODUCT_NAMES[requirement.product] ?? requirement.product;
  const minimum = /^>=(\d+(?:\.\d+)*)$/.exec(requirement.constraint);
  return `${name} ${minimum?.[1] === undefined ? requirement.constraint : m.requirements.orLater(minimum[1])}`;
}

/** Stable id for a requirement, usable in DOM ids. */
export function requirementId(requirement: Requirement): string {
  const raw = `${requirement.ecosystem}-${requirement.product}-${requirement.constraint}`;
  return `requirement-${raw.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

/** File name for a downloaded plan, e.g. "obituario-nodejs-18.md" or "obituario-actions-checkout-3.md". */
export function planFileName(finding: Finding): string {
  const slug = `${finding.artifact.product}-${finding.artifact.cycle}`
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return `obituario-${slug === '' ? 'plan' : slug}.md`;
}

/** Stable id for a notice, usable in DOM ids. */
export function findingId(finding: Finding): string {
  const raw = `${finding.artifact.ecosystem}-${finding.artifact.product}-${finding.artifact.cycle}`;
  return `notice-${raw.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

/** Link to the exact line on GitHub, pinned to the scanned commit. Null for local sources. */
export function locationHref(source: SourceInfo, location: Location): string | null {
  if (source.kind !== 'github') return null;
  const path = location.file.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.repo)}/blob/${source.commitSha}/${path}#L${location.line}`;
}

export function describeSource(source: SourceInfo, m: Messages, locale: Locale): string {
  switch (source.kind) {
    case 'github':
      return m.source.github(`${source.owner}/${source.repo}`, source.commitSha.slice(0, 7), source.files);
    case 'zip':
      return m.source.zip(source.name);
    case 'folder':
      return m.source.folder(source.name);
    case 'demo':
      return m.source.demo(source.name, formatDate(source.recordedOn, locale));
  }
}

/**
 * User-facing text for a failure. Only translated, fixed messages are shown:
 * never the raw error text, which could echo a URL or a token.
 */
export function describeError(error: unknown, m: Messages, locale: Locale): string {
  if (error instanceof InvalidGitHubUrlError) return m.errors.invalidUrl;
  if (error instanceof ArchiveError) {
    if (error.code === 'rate-limited' && error.resetAt !== undefined) {
      return m.errors.rateLimitedUntil(formatDateTime(error.resetAt, locale));
    }
    return m.errors.archive[error.code];
  }
  return m.errors.unexpected;
}
