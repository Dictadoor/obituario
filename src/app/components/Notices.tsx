import { forwardRef } from 'react';
import type { EolStatus, Finding } from '../../core/models.js';
import { sortFindings, STATUS_ORDER } from '../../core/report.js';
import {
  countdown,
  describeSource,
  findingId,
  findingName,
  formatDate,
  locationHref,
} from '../format.js';
import type { Locale, Messages } from '../i18n.js';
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

export const Notices = forwardRef<HTMLHeadingElement, NoticesProps>(function Notices(
  { outcome, m, locale, today, onPlan, onReset },
  headingRef,
) {
  const { result, source } = outcome;
  const findings = sortFindings(result.findings);

  return (
    <section className="notices" aria-labelledby="notices-heading">
      <div className="notices__head">
        <h2 id="notices-heading" ref={headingRef} tabIndex={-1} className="section-title">
          {m.results.heading}
        </h2>
        <p className="notices__source">{describeSource(source, m, locale)}</p>
        <p className="notices__count">{m.results.examined(result.summary.totalArtifacts)}</p>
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

      {findings.length === 0 ? (
        <p className="notices__empty">{m.results.empty}</p>
      ) : (
        <ol className="notices__list">
          {findings.map(finding => (
            <li key={findingId(finding)}>
              <Notice finding={finding} source={source} m={m} locale={locale} today={today} onPlan={onPlan} />
            </li>
          ))}
        </ol>
      )}

      <p className="notices__again">
        <button type="button" className="button" onClick={onReset}>{m.results.again}</button>
      </p>
    </section>
  );
});

interface NoticeProps {
  finding: Finding;
  source: SourceInfo;
  m: Messages;
  locale: Locale;
  today: string;
  onPlan: (finding: Finding) => void;
}

function Notice({ finding, source, m, locale, today, onPlan }: NoticeProps) {
  const id = findingId(finding);
  const name = findingName(finding);
  const kind = m.ecosystem[finding.artifact.ecosystem];
  const { eolInfo } = finding;
  const support = eolInfo.supportDate ?? null;

  return (
    <article className={`notice status--${finding.status}`} aria-labelledby={`${id}-title ${id}-kind`}>
      <p className="notice__status">
        <span aria-hidden="true">{STATUS_GLYPH[finding.status]}</span> {m.status[finding.status]}
      </p>
      <h3 id={`${id}-title`} className="notice__title">{name}</h3>
      <p id={`${id}-kind`} className="notice__kind">{kind}</p>
      <p className="notice__countdown">{countdown(finding, m)}</p>

      <dl className="notice__facts">
        {eolInfo.eolDate !== null && (
          <div>
            <dt>{m.finding.eol}</dt>
            <dd><time dateTime={eolInfo.eolDate}>{formatDate(eolInfo.eolDate, locale)}</time></dd>
          </div>
        )}
        {support !== null && (
          <div>
            <dt>{support <= today ? m.finding.supportEnded : m.finding.supportUntil}</dt>
            <dd><time dateTime={support}>{formatDate(support, locale)}</time></dd>
          </div>
        )}
        <div>
          <dt>{m.finding.declaredAt}</dt>
          <dd>
            <ul className="notice__locations">
              {finding.artifact.locations.map(location => {
                const label = `${location.file}:${location.line}`;
                const href = locationHref(source, location);
                return (
                  <li key={label}>
                    {href === null ? <code>{label}</code> : <a href={href} rel="noopener noreferrer"><code>{label}</code></a>}
                  </li>
                );
              })}
            </ul>
          </dd>
        </div>
        {eolInfo.sourceUrl !== undefined && (
          <div>
            <dt>{m.finding.source}</dt>
            <dd><a href={eolInfo.sourceUrl} rel="noopener noreferrer">{new URL(eolInfo.sourceUrl).host}</a></dd>
          </div>
        )}
      </dl>

      <button
        type="button"
        className="button notice__plan"
        onClick={() => onPlan(finding)}
        aria-label={m.finding.planFor(name, kind)}
      >
        {m.finding.plan}
      </button>
    </article>
  );
}
