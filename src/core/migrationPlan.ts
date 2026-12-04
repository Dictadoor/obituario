/**
 * Obituario – Migration Plan Generator
 * Produces EARS-formatted Markdown guidance for each finding.
 * EARS grammar: WHEN … SHALL … and WHERE … SHALL …
 *
 * Migration targets come only from EolInfo.successor: a still-supported newer
 * cycle of the same product (same language family for AWS Lambda). When no
 * successor is known the plan says "the latest stable release of a supported
 * cycle" rather than inventing a version number.
 *
 * Deadlines are the cited end-of-life date itself. The status thresholds
 * (90 and 365 days) only classify a finding; they are never the deadline.
 * Warnings state what the cited source says, never estimates of risk.
 */

import type { Ecosystem, EolStatus, EolInfo, SupportPolicy, SupportTier } from './models.js';

/** What each tier of a published support policy receives, in the policy's words. */
export const TIER_RECEIVES: Readonly<Record<SupportTier, string>> = {
  regular: 'regular patches',
  important: 'important fixes and security patches',
  security: 'security patches only',
  unsupported: 'no updates',
};

/** A plan for a version classified by its project's own policy, which publishes no dates. */
function policyPlan(name: string, product: string, policy: SupportPolicy, eolInfo: EolInfo, ecosystem: Ecosystem | undefined): string {
  const source = eolInfo.sourceUrl === undefined ? '' : `\n> Source: <${eolInfo.sourceUrl}>`;
  const noDates = `${policy.publisher} publishes support rules, not end-of-life dates, so this plan has no deadline.`;
  if (policy.tier === 'unsupported') {
    const target = eolInfo.successor === undefined ? 'a supported release line' : `**${product} ${eolInfo.successor}**`;
    return [
      `### ⚰️ \`${name}\` is no longer supported`,
      '',
      `WHEN \`${name}\` is in the ${policy.line} release line, which ${policy.publisher}'s release policy no longer supports,`,
      `the developer SHALL upgrade to ${target}.`,
      '',
      `WHEN the upgrade to ${target} is made,`,
      `the developer SHALL test the application on ${target} before deploying ${deployable(ecosystem)}.`,
      '',
      `> **Warning:** \`${name}\` receives no further fixes, security fixes included, under ${policy.publisher}'s release policy.`,
      `> ${noDates}${source}`,
    ].join('\n');
  }
  const latest = eolInfo.latestRelease !== undefined && eolInfo.latestRelease !== name.split(' ').pop() ? ` The newest ${policy.line} release is ${eolInfo.latestRelease}.` : '';
  return [
    `### ✅ \`${name}\` is supported under ${policy.publisher}'s release policy`,
    '',
    `WHERE \`${name}\` is in the ${policy.line} release line, which receives ${TIER_RECEIVES[policy.tier]},`,
    `the developer SHALL install the newest ${policy.line} patch release.${latest}`,
    '',
    `WHEN ${policy.publisher} publishes a new minor or major release,`,
    `the developer SHALL check whether the ${policy.line} line is still supported under that policy.`,
    '',
    `> ${noDates}${source}`,
  ].join('\n');
}

export interface MigrationPlanInput {
  product: string;
  cycle: string;
  status: EolStatus;
  eolInfo: EolInfo;
  /** Days until eolInfo.eolDate, as shown in the countdown. Omitted when unknown. */
  daysUntilEol?: number | null;
  /** What declared the version, so the plan names the right thing to deploy. */
  ecosystem?: Ecosystem;
}

/** "24" → "nodejs 24"; ids that already name themselves ("nodejs24.x", "gpt-4o") stay as they are. */
function targetName(product: string, successor: string): string {
  return /[a-z]/i.test(successor) ? successor : `${product} ${successor}`;
}

/** "183 days remain", "1 day remains", "today". */
function remaining(days: number | null | undefined): string {
  if (days === null || days === undefined || days < 0) return '';
  if (days === 0) return ' (today)';
  return days === 1 ? ' (1 day remains)' : ` (${days} days remain)`;
}

/**
 * Products whose endoflife.date `eol` date means something narrower than
 * "end of life". For Ubuntu it is the end of standard security maintenance
 * (endoflife.date column "Maintenance & Security Support"; Canonical calls it
 * "Standard security maintenance"). Expanded Security Maintenance follows it.
 */
const EOL_PHRASE: Readonly<Record<string, string>> = {
  ubuntu: 'the end of standard security maintenance',
};

/** What a successful upgrade ships, for the "test before deploying" requirement. */
function deployable(ecosystem: Ecosystem | undefined): string {
  if (ecosystem === 'docker') return 'the updated image';
  if (ecosystem === 'ai-model') return 'the change';
  return 'the updated build';
}

/** A factual note on what the passed date means, per the cited source. */
function deadWarning(name: string, eolDate: string | null, input: MigrationPlanInput): string {
  const when = eolDate === null ? 'has reached its end of life' : `reached its end of life on ${eolDate}`;
  if (input.ecosystem === 'ai-model') {
    return `\`${name}\` ${eolDate === null ? 'has been retired' : `was retired on ${eolDate}`} according to the provider's deprecation page.`;
  }
  if (input.product === 'aws-lambda') {
    return `\`${name}\` ${when} according to the AWS Lambda runtime policy, which blocks function updates on the runtime after that date.`;
  }
  if (input.product === 'ubuntu') {
    return `\`${name}\` ${eolDate === null ? 'is past' : `passed`} ${EOL_PHRASE['ubuntu']}${eolDate === null ? '' : ` on ${eolDate}`}. Standard security updates for it have stopped.`;
  }
  return `\`${name}\` ${when} according to the cited source. Its maintainers no longer publish fixes for it, security fixes included.`;
}

/** Ubuntu's Expanded Security Maintenance, stated beside the standard deadline it does not replace. */
function extendedNote(input: MigrationPlanInput): string {
  const until = input.eolInfo.extendedSupportDate;
  if (until === undefined) return '';
  if (input.product === 'ubuntu') {
    return `\n> Expanded Security Maintenance (ESM) through an Ubuntu Pro subscription continues until ${until}. ` +
      'It extends security coverage but does not move the deadline above.';
  }
  return `\n> Extended support is listed until ${until}. It does not move the deadline above.`;
}

/**
 * Returns an EARS-formatted Markdown string.
 * Never invents dates or version numbers; uses only what EolInfo provides.
 */
export function generateMigrationPlan(input: MigrationPlanInput): string {
  const { product, cycle, status, eolInfo, daysUntilEol } = input;
  const name = `${product} ${cycle}`;
  if (eolInfo.supportPolicy !== undefined) return policyPlan(name, product, eolInfo.supportPolicy, eolInfo, input.ecosystem);
  // Only a still-supported successor cycle is ever named as the target. latestRelease
  // (the newest patch of the declared, possibly retired, cycle) is deliberately ignored.
  const successor =
    eolInfo.successor !== undefined && eolInfo.successor !== cycle ? eolInfo.successor : undefined;
  const target = successor !== undefined ? `**${targetName(product, successor)}**` : undefined;
  const upgradeTarget = target !== undefined ? ` ${target}` : ' the latest stable release of a supported cycle';
  const testTarget = target ?? 'the supported version it moves to';
  const sourceNote = eolInfo.sourceUrl
    ? `\n> Source: <${eolInfo.sourceUrl}>`
    : '';
  const eolPhrase = EOL_PHRASE[product] ?? 'end-of-life';
  const reaches = EOL_PHRASE[product] !== undefined ? `reaches ${eolPhrase}` : 'reaches end-of-life';
  const date = eolInfo.eolDate;
  const testLine = [
    `WHEN the upgrade to ${testTarget} is made,`,
    `the developer SHALL test the application on ${testTarget} before deploying ${deployable(input.ecosystem)}.`,
  ];

  switch (status) {
    case 'dead':
      return [
        `### ⚰️ \`${name}\` is end-of-life`,
        '',
        `WHEN \`${name}\` has passed its end-of-life date${date ? ` (${date})` : ''},`,
        `the developer SHALL upgrade to${upgradeTarget} and remove all references to \`${cycle}\`.`,
        '',
        ...testLine,
        '',
        `> **Warning:** ${deadWarning(name, date, input)}${extendedNote(input)}${sourceNote}`,
      ].join('\n');

    case 'critical':
      return [
        `### 🚨 \`${name}\` ${reaches} on ${date ?? 'an imminent date'}${remaining(daysUntilEol)}`,
        '',
        `WHEN \`${name}\` ${reaches} on \`${date ?? 'an imminent date'}\`,`,
        `the developer SHALL complete migration to${upgradeTarget} before ${date ? `\`${date}\`` : 'that date'}.`,
        '',
        ...testLine,
        '',
        `> **Classified critical:** 90 days or fewer remain before this date. Open a migration ticket and schedule the upgrade now.${extendedNote(input)}${sourceNote}`,
      ].join('\n');

    case 'endangered':
      return [
        `### ⚠️ \`${name}\` ${reaches} on ${date ?? 'a date within one year'}${remaining(daysUntilEol)}`,
        '',
        `WHERE \`${name}\` is scheduled to reach ${EOL_PHRASE[product] ?? 'end-of-life'} on \`${date ?? 'a date within one year'}\`,`,
        `the developer SHALL complete migration to${upgradeTarget} before ${date ? `\`${date}\`` : 'that date'}.`,
        '',
        ...testLine,
        '',
        `> **Classified endangered:** 365 days or fewer remain before this date. Schedule the upgrade so it ships before the deadline.${extendedNote(input)}${sourceNote}`,
      ].join('\n');

    case 'alive':
      return [
        `### ✅ \`${name}\` is actively supported`,
        '',
        `WHERE \`${name}\` has an end-of-life date of \`${date ?? 'not yet announced'}\`,`,
        `the developer SHALL monitor the [endoflife.date](https://endoflife.date/${encodeURIComponent(product)}) calendar`,
        `and schedule migration before that date.${extendedNote(input)}${sourceNote}`,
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
