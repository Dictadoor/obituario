/**
 * Obituario – Migration Plan Generator
 * Produces EARS-formatted Markdown guidance for each finding.
 * EARS grammar: WHEN … SHALL … and WHERE … SHALL …
 *
 * Migration targets use latestRelease from EolInfo (which is a *supported*
 * cycle from the same product, never the last patch of the retiring cycle).
 * When latestRelease is absent we say "the latest stable release" rather than
 * inventing a version number.
 */

import type { EolStatus, EolInfo } from './models.js';

export interface MigrationPlanInput {
  product: string;
  cycle: string;
  status: EolStatus;
  eolInfo: EolInfo;
}

/**
 * Returns an EARS-formatted Markdown string.
 * Never invents dates or version numbers; uses only what EolInfo provides.
 */
export function generateMigrationPlan(input: MigrationPlanInput): string {
  const { product, cycle, status, eolInfo } = input;
  const name = `${product} ${cycle}`;
  // latestRelease is a currently-supported cycle, not the last patch of the retired one
  const upgradeTarget = eolInfo.latestRelease
    ? ` **${eolInfo.latestRelease}**`
    : ' the latest stable release';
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
