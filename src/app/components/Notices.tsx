import { forwardRef } from 'react';
import type { Artifact, EolStatus, Finding, Location, Requirement } from '../../core/models.js';
import { scanVerdict, sortFindings, STATUS_ORDER, unconfirmedCount } from '../../core/report.js';
import { nodeRuntimeUnknown } from '../../core/textReport.js';
import {
  countdown,
  describeSource,
  findingId,
  findingName,
  formatDate,
  isUpcoming,
  leadFinding,
  locationHref,
  requirementId,
  requirementName,
} from '../format.js';
import type { LifecycleTerms, Locale, Messages } from '../i18n.js';
import type { ScanOutcome, SourceInfo } from '../types.js';

/** A glyph beside each status label, so status never relies on colour alone. */
const STATUS_GLYPH: Readonly<Record<EolStatus, string>> = {
  dead: '✝',
  critical: '⌛',
  endangered: '☾',
  unknown: '?',
  alive: '✦',
};

interface NoticesProps {
  outcome: ScanOutcome;
  m: Messages;
  locale: Locale;
  today: string;
  onPlan: (finding: Finding) => void;
  onReset: () => void;
}

/**
 * The printed edition. The soonest upcoming end of life leads the sheet with
 * its countdown as the headline; the other notices follow in status order.
 */
export const Notices = forwardRef<HTMLHeadingElement, NoticesProps>(function Notices(
  { outcome, m, locale, today, onPlan, onReset },
  headingRef,
) {
  const { result, source } = outcome;
  const sorted = sortFindings(result.findings);
  const lead = leadFinding(sorted);
  const findings = lead === null ? sorted : [lead, ...sorted.filter(f => f !== lead)];
  const verdict = scanVerdict(result);
  const unconfirmed = unconfirmedCount(result);

  return (
    <section className="notices" aria-labelledby="notices-heading">
      <div className="notices__head">
        <h2 id="notices-heading" ref={headingRef} tabIndex={-1} className="section-title notices__title">
          {m.results.heading}
        </h2>
        <p className="notices__source">{describeSource(source, m, locale)}</p>
        <p className="notices__count">
          {m.results.examined(result.summary.totalArtifacts)}
          {result.requirements.length > 0 && ` · ${m.requirements.count(result.requirements.length)}`}
        </p>
      </div>

      <ul className="tally" aria-label={m.results.summaryLabel}>
        {STATUS_ORDER.map(status => (
          <li key={status} className={`tally__item status--${status}`}>
            <span aria-hidden="true" className="tally__glyph">{STATUS_GLYPH[status]}</span>
            <span className="tally__count">{result.summary.byStatus[status]}</span>
            <span className="tally__label">{m.status[status]}</span>
          </li>
        ))}
      </ul>

      {verdict === 'no-end-of-support' && (
        <p className="notices__verdict">
          {unconfirmed === 0 && result.supportUnconfirmed.length === 0 ? m.verdict.noEndOfSupport : m.verdict.noEndOfSupportKnown}
        </p>
      )}
      {/* Packages without lifecycle data are never counted, but a confirmed result still says they exist. */}
      {(verdict === 'end-of-support' || verdict === 'no-end-of-support') && result.supportUnconfirmed.length > 0 && (
        <p className="notices__verdict notices__verdict--unconfirmed">{m.unconfirmed.disclosed(result.supportUnconfirmed.length)}</p>
      )}
      {verdict === 'support-unconfirmed' && (
        <div className="notices__empty notices__empty--unconfirmed">
          <p className="notices__empty-title">{m.verdict.unconfirmedTitle}</p>
          <p>{m.verdict.unconfirmedBody}</p>
        </div>
      )}
      {/* Unknowns are disclosed beside any confirmed result; they never read as supported. */}
      {(verdict === 'end-of-support' || verdict === 'no-end-of-support') && unconfirmed > 0 && (
        <p className="notices__verdict notices__verdict--unconfirmed">{m.verdict.unconfirmedSome(unconfirmed)}</p>
      )}

      {verdict === 'nothing-found' && (
        <div className="notices__empty">
          <p className="notices__empty-title">{m.results.empty}</p>
          <p>{m.results.emptyHint}</p>
        </div>
      )}
      {verdict === 'requirements-only' && (
        <div className="notices__empty notices__empty--requirements">
          <p className="notices__empty-title">{m.verdict.requirementsOnlyTitle}</p>
          <p>{m.verdict.requirementsOnlyBody}</p>
        </div>
      )}
      {findings.length > 0 && (
        <ol className="notices__list">
          {findings.map(finding => (
            <li key={findingId(finding)} className={finding === lead ? 'notices__lead' : undefined}>
              <Notice
                finding={finding}
                lead={finding === lead}
                source={source}
                m={m}
                locale={locale}
                today={today}
                onPlan={onPlan}
              />
            </li>
          ))}
        </ol>
      )}

      {result.requirements.length > 0 && <Requirements requirements={result.requirements} source={source} m={m} />}

      {(result.supportUnconfirmed.length > 0 || nodeRuntimeUnknown(result)) && (
        <SupportUnconfirmed packages={result.supportUnconfirmed} nodeUnknown={nodeRuntimeUnknown(result)} source={source} m={m} />
      )}

      <p className="notices__again">
        <button type="button" className="button" onClick={onReset}>{m.results.again}</button>
      </p>
    </section>
  );
});

interface NoticeProps {
  finding: Finding;
  lead: boolean;
  source: SourceInfo;
  m: Messages;
  locale: Locale;
  today: string;
  onPlan: (finding: Finding) => void;
}

function Notice({ finding, lead, source, m, locale, today, onPlan }: NoticeProps) {
  const id = findingId(finding);
  const name = findingName(finding);
  const kind = m.ecosystem[finding.artifact.ecosystem];
  const { eolInfo } = finding;
  const support = eolInfo.supportDate ?? null;
  const extended = eolInfo.extendedSupportDate ?? null;
  // Product-specific labels (Ubuntu) where the generic "End of life" would mislead.
  const terms: LifecycleTerms | undefined = (m.lifecycleTerms as Readonly<Record<string, LifecycleTerms>>)[finding.artifact.product];
  const sourceHost = eolInfo.sourceUrl === undefined ? null : new URL(eolInfo.sourceUrl).host;
  // An upcoming end of life is the headline of its notice: it is read before the name.
  const upcoming = isUpcoming(finding);
  const classes = ['notice', `status--${finding.status}`];
  if (upcoming) classes.push('notice--upcoming');
  if (lead) classes.push('notice--lead');

  const countdownLine = (
    <p className={upcoming ? 'notice__countdown notice__countdown--headline' : 'notice__countdown'}>
      {countdown(finding, m)}
    </p>
  );

  return (
    <article className={classes.join(' ')} aria-labelledby={`${id}-title ${id}-kind`}>
      {lead && <p className="notice__kicker">{m.results.leadKicker}</p>}
      {/* For expired versions this line is drawn as a red ink stamp. */}
      <p className="notice__status">
        <span aria-hidden="true">{STATUS_GLYPH[finding.status]}</span> {m.status[finding.status]}
      </p>
      {upcoming && countdownLine}
      <h3 id={`${id}-title`} className="notice__title">{name}</h3>
      <p id={`${id}-kind`} className="notice__kind">{kind}</p>
      {!upcoming && countdownLine}
      {terms !== undefined && sourceHost !== null && eolInfo.eolDate !== null && (
        <p className="notice__basis">{terms.basis(sourceHost)}</p>
      )}
      {eolInfo.supportPolicy !== undefined && (
        <p className="notice__basis">{m.policy.basis(eolInfo.supportPolicy.publisher, eolInfo.supportPolicy.line)}</p>
      )}

      <dl className="notice__facts">
        {eolInfo.supportPolicy !== undefined && (
          <div className="notice__fact">
            <dt>{m.policy.line}</dt>
            <dd>{eolInfo.supportPolicy.line}</dd>
          </div>
        )}
        <div className="notice__fact notice__fact--where">
          <dt>{m.finding.declaredAt}</dt>
          <dd>
            <ul className="notice__locations">
              {finding.artifact.locations.map(location => {
                const label = `${location.file}:${location.line}`;
                const href = locationHref(source, location);
                return (
                  <li key={label}>
                    {href === null ? <code>{label}</code> : <a href={href} rel="noopener noreferrer"><code>{label}</code></a>}
                    {location.evidence !== undefined && <span className="evidence"> · {m.evidence[location.evidence]}</span>}
                  </li>
                );
              })}
            </ul>
          </dd>
        </div>
        {eolInfo.eolDate !== null && (
          <div className="notice__fact">
            <dt>{terms === undefined ? m.finding.eol : eolInfo.eolDate <= today ? terms.eolEnded : terms.eol}</dt>
            <dd><time dateTime={eolInfo.eolDate}>{formatDate(eolInfo.eolDate, locale)}</time></dd>
          </div>
        )}
        {support !== null && (
          <div className="notice__fact">
            <dt>
              {support <= today ? (terms?.supportEnded ?? m.finding.supportEnded) : (terms?.supportUntil ?? m.finding.supportUntil)}
            </dt>
            <dd><time dateTime={support}>{formatDate(support, locale)}</time></dd>
          </div>
        )}
        {extended !== null && (
          <div className="notice__fact">
            <dt>{terms?.extendedUntil ?? m.finding.extendedUntil}</dt>
            <dd><time dateTime={extended}>{formatDate(extended, locale)}</time></dd>
          </div>
        )}
        {eolInfo.sourceUrl !== undefined && (
          <div className="notice__fact">
            <dt>{m.finding.source}</dt>
            <dd><a href={eolInfo.sourceUrl} rel="noopener noreferrer">{new URL(eolInfo.sourceUrl).host}</a></dd>
          </div>
        )}
      </dl>

      <button
        type="button"
        className="button button--primary notice__plan"
        onClick={() => onPlan(finding)}
        aria-label={m.finding.planFor(name, kind)}
      >
        {m.finding.plan}
      </button>
    </article>
  );
}

interface RequirementsProps {
  requirements: readonly Requirement[];
  source: SourceInfo;
  m: Messages;
}

/**
 * Minimums and ranges, each with its evidence. They are never evaluated, so
 * they carry no status, countdown or migration plan.
 */
function Requirements({ requirements, source, m }: RequirementsProps) {
  return (
    <section className="requirements" aria-labelledby="requirements-heading">
      <h3 id="requirements-heading" className="requirements__title">{m.requirements.heading}</h3>
      <p className="requirements__intro">{m.requirements.intro}</p>
      <ul className="requirements__list">
        {requirements.map((requirement, index) => {
          const id = `${requirementId(requirement)}-${index}`;
          return (
            <li key={id} className="requirement">
              <h4 id={`${id}-title`} className="requirement__name">{requirementName(requirement, m)}</h4>
              <p className="requirement__kind">{m.ecosystem[requirement.ecosystem]}</p>
              {requirement.asWritten === true && <p className="requirement__note">{m.requirements.notInterpreted}</p>}
              <ul className="requirement__evidence">
                {requirement.locations.map(location => (
                  <EvidenceLine key={`${location.file}:${location.line}`} location={location} source={source} m={m} />
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface SupportUnconfirmedProps {
  packages: readonly Artifact[];
  nodeUnknown: boolean;
  source: SourceInfo;
  m: Messages;
}

/**
 * Packages with no reliable lifecycle data, one compact line each: name,
 * resolved version and its evidence. No status, countdown or plan, and not in
 * the tally. Also says when the installed Node.js version is unknown.
 */
function SupportUnconfirmed({ packages, nodeUnknown, source, m }: SupportUnconfirmedProps) {
  return (
    <section className="unconfirmed" aria-labelledby="unconfirmed-heading">
      <h3 id="unconfirmed-heading" className="requirements__title">{m.unconfirmed.heading}</h3>
      {packages.length > 0 && <p className="requirements__intro">{m.unconfirmed.intro(packages.length)}</p>}
      {packages.length > 0 && (
        <ul className="unconfirmed__list">
          {packages.map(pkg => (
            <li key={`${pkg.product}@${pkg.cycle}`} className="unconfirmed__item">
              <span className="unconfirmed__name">{pkg.product} {pkg.cycle}</span>
              {pkg.locations.map(location => {
                const label = `${location.file}:${location.line}`;
                const href = locationHref(source, location);
                return (
                  <span key={label} className="unconfirmed__where">
                    {' · '}
                    {href === null ? <code>{label}</code> : <a href={href} rel="noopener noreferrer"><code>{label}</code></a>}
                    {location.evidence === 'requirement' && <> <code className="unconfirmed__range">{location.raw}</code></>}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      )}
      {nodeUnknown && <p className="unconfirmed__node">{m.unconfirmed.nodeUnknown}</p>}
    </section>
  );
}

function EvidenceLine({ location, source, m }: { location: Location; source: SourceInfo; m: Messages }) {
  const label = `${location.file}:${location.line}`;
  const href = locationHref(source, location);
  return (
    <li>
      {href === null ? <code>{label}</code> : <a href={href} rel="noopener noreferrer"><code>{label}</code></a>}
      <span className="evidence"> · {m.evidence[location.evidence ?? 'version']}</span>
      <span className="requirement__raw">
        <span className="visually-hidden">{m.requirements.asWritten}: </span>
        <q>{location.raw}</q>
      </span>
    </li>
  );
}
