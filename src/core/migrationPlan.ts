/**
 * Obituario – Migration Plan Generator
 * Produces EARS-formatted Markdown guidance for each finding.
 * EARS grammar: WHEN … SHALL … and WHERE … SHALL …
 *
 * Migration targets come only from EolInfo.successor: a still-supported newer
 * cycle of the same product (same language family for AWS Lambda). When no
 * successor is known the plan says "the latest stable release of a supported
 * cycle" rather than inventing a version number.
 */

import type { EolStatus, EolInfo } from './models.js';

export interface MigrationPlanInput {
  product: string;
  cycle: string;
  status: EolStatus;
  eolInfo: EolInfo;
}

/** "24" → "nodejs 24"; ids that already name themselves ("nodejs24.x", "gpt-4o") stay as they are. */
function targetName(product: string, successor: string): string {
  return /[a-z]/i.test(successor) ? successor : `${product} ${successor}`;
}

/**
 * Returns an EARS-formatted Markdown string.
 * Never invents dates or version numbers; uses only what EolInfo provides.
 */
export function generateMigrationPlan(input: MigrationPlanInput): string {
  const { product, cycle, status, eolInfo } = input;
  const name = `${product} ${cycle}`;
  // Only a still-supported successor cycle is ever named as the target. latestRelease
  // (the newest patch of the declared, possibly retired, cycle) is deliberately ignored.
  const successor =
    eolInfo.successor !== undefined && eolInfo.successor !== cycle ? eolInfo.successor : undefined;
  const upgradeTarget = successor !== undefined
    ? ` **${targetName(product, successor)}**`
    : ' the latest stable release of a supported cycle';
  const sourceNote = eolInfo.sourceUrl
    ? `\n> Source: <${eolInfo.sourceUrl}>`
    : '';

  switch (status) {
    case 'dead':
      return [
        `### ⚰️ \`${name}\` is end-of-life`,
        '',
        `WHEN \`${name}\` has passed its end-of-life date${eolInfo.eolDate ? ` (${eolInfo.eolDate})` : ''},`,
        `the developer SHALL immediately upgrade to${upgradeTarget} and remove all references to \`${cycle}\`.`,
        '',
        `> **Action required:** Every day this remains in production accumulates unpatched CVEs.${sourceNote}`,
      ].join('\n');

    case 'critical':
      return [
        `### 🚨 \`${name}\` reaches end-of-life in ≤ 90 days`,
        '',
        `WHEN \`${name}\` reaches end-of-life on \`${eolInfo.eolDate ?? 'an imminent date'}\`,`,
        `the developer SHALL complete migration to${upgradeTarget} before that date.`,
        '',
        `> **Recommended now:** Open a migration ticket, freeze new features on this cycle, and schedule the upgrade.${sourceNote}`,
      ].join('\n');

    case 'endangered':
      return [
        `### ⚠️ \`${name}\` reaches end-of-life within 365 days`,
        '',
        `WHERE \`${name}\` is scheduled to reach end-of-life on \`${eolInfo.eolDate ?? 'a date within one year'}\`,`,
        `the developer SHALL plan and execute migration to${upgradeTarget} within the next 365 days.`,
        '',
        `> **Recommended:** Add this upgrade to the next quarterly planning cycle.${sourceNote}`,
      ].join('\n');

    case 'alive':
      return [
        `### ✅ \`${name}\` is actively supported`,
        '',
        `WHERE \`${name}\` has an end-of-life date of \`${eolInfo.eolDate ?? 'not yet announced'}\`,`,
        `the developer SHALL monitor the [endoflife.date](https://endoflife.date/${encodeURIComponent(product)}) calendar`,
        `and schedule migration before that date.${sourceNote}`,
      ].join('\n');

    case 'unknown':
    default:
      return [
        `### ❓ \`${name}\` — EOL date unknown`,
        '',
        `WHERE no end-of-life date is available for \`${name}\`,`,
        `the developer SHALL verify its support status at [endoflife.date](https://endoflife.date/${encodeURIComponent(product)})`,
        `and at the official vendor documentation before the next release.${sourceNote}`,
      ].join('\n');
  }
}
