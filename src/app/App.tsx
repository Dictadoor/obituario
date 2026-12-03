import { useCallback, useEffect, useRef, useState } from 'react';
import type { Finding } from '../core/models.js';
import { DecorImage, decorStyle, PressDecor } from './components/Decor.js';
import { Masthead } from './components/Masthead.js';
import { MigrationDialog } from './components/MigrationDialog.js';
import { Notices } from './components/Notices.js';
import { ScanForm } from './components/ScanForm.js';
import { searchForRepo } from './deepLink.js';
import { describeError, formatDate, isoDay } from './format.js';
import { detectLocale, MESSAGES, readStoredLocale, storeLocale, type Locale } from './i18n.js';
import { AmbiguousZipRootError, type LocalFile, type Phase, type ScanOutcome, type ScanServices, type ZipRootChoice } from './types.js';

export interface AppProps {
  services: ScanServices;
  /** Wall clock for the masthead date and support-date wording. */
  now?: () => Date;
  storage?: Storage | undefined;
  languages?: readonly string[];
  /** GitHub URL from a ?repo= deep link; scanned once on load. */
  initialRepo?: string | null;
  /** Replaces the page's query string so a GitHub scan can be shared as a link. */
  replaceSearch?: (search: string) => void;
}

type View =
  | { kind: 'idle' }
  | { kind: 'busy'; phase: Phase }
  /** `edition` numbers each scan, so a new result is printed (and revealed) afresh. */
  | { kind: 'done'; outcome: ScanOutcome; edition: number }
  | { kind: 'error'; error: unknown };

export function App({ services, now = () => new Date(), storage, languages, initialRepo = null, replaceSearch }: AppProps) {
  const [locale, setLocale] = useState<Locale>(() => readStoredLocale(storage) ?? detectLocale(languages));
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [planFor, setPlanFor] = useState<Finding | null>(null);
  const noticesHeading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  const m = MESSAGES[locale];
  const today = isoDay(now());

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `${m.title} · ${m.tagline}`;
  }, [locale, m]);

  // Move focus to the outcome so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (view.kind === 'done') noticesHeading.current?.focus();
    if (view.kind === 'error') errorRef.current?.focus();
  }, [view.kind]);

  const chooseLocale = (next: Locale) => {
    setLocale(next);
    storeLocale(storage, next);
  };

  const start = useCallback((task: (onPhase: (phase: Phase) => void) => Promise<ScanOutcome>) => {
    const id = ++run.current;
    setPlanFor(null);
    setView({ kind: 'busy', phase: 'reading' });
    const onPhase = (phase: Phase) => {
      if (run.current === id) setView({ kind: 'busy', phase });
    };
    task(onPhase).then(
      outcome => { if (run.current === id) setView({ kind: 'done', outcome, edition: id }); },
      error => { if (run.current === id) setView({ kind: 'error', error }); },
    );
  }, []);

  const scanGitHub = useCallback(
    (url: string) =>
      start(async onPhase => {
        const outcome = await services.github(url, onPhase);
        const { source } = outcome;
        if (source.kind === 'github') replaceSearch?.(searchForRepo(source.owner, source.repo, source.ref));
        return outcome;
      }),
    [services, start, replaceSearch],
  );

  // A ?repo= deep link scans once on load (the ref keeps StrictMode from scanning twice).
  const deepLinked = useRef(false);
  useEffect(() => {
    if (initialRepo === null || deepLinked.current) return;
    deepLinked.current = true;
    scanGitHub(initialRepo);
  }, [initialRepo, scanGitHub]);

  // The last uploaded ZIP, so the answer to the top-level folder question can rescan it.
  const lastZip = useRef<LocalFile | null>(null);
  const scanZip = useCallback(
    (file: LocalFile, root?: ZipRootChoice) => {
      lastZip.current = file;
      start(onPhase => services.zip(file, onPhase, root));
    },
    [services, start],
  );

  const busy = view.kind === 'busy';
  const rootQuestion = view.kind === 'error' && view.error instanceof AmbiguousZipRootError ? view.error.root : null;

  return (
    <div className="page" style={decorStyle()}>
      <a className="skip-link" href="#main">{m.skipLink}</a>
      <div className="press">
        <PressDecor />
        <Masthead m={m} locale={locale} date={formatDate(today, locale)} onLocale={chooseLocale} />

        <main id="main" tabIndex={-1} className="press__bed">
          {/* Left: the type case, with the candle and the controls. */}
          <div className="cabinet">
            <div className="cabinet__shelf">
              <DecorImage slot="candle" className="decor--candle" />
              <DecorImage slot="catPrint" className="decor--cat-print" />
            </div>
            <ScanForm
              m={m}
              busy={busy}
              initialUrl={initialRepo ?? ''}
              onGitHub={scanGitHub}
              onZip={(file: LocalFile) => scanZip(file)}
              onFolder={(files: LocalFile[]) => start(onPhase => services.folder(files, onPhase))}
              onDemo={() => start(() => services.demo())}
            />
          </div>

          {/* Right: the sheet feeding out from under the roller. */}
          <div className={`edition edition--${view.kind}`}>
            <div className={busy ? 'roller roller--turning' : 'roller'} aria-hidden="true" />
            <div className="stage">
              <DecorImage slot="engraving" className="decor--engraving" />

              {/* The live status stays outside the aria-busy region: screen readers may hold
                  back updates inside a busy region, and this line must be announced while
                  the scan runs. It keeps its place on the sheet, under the engraving. */}
              <p className="status-line" role="status" aria-live="polite">
                {view.kind === 'busy' ? m.phase[view.phase] : ''}
              </p>

              <div className="stage__content" aria-busy={busy}>

                {view.kind === 'idle' && (
                  <div className="stage__idle">
                    <p className="stage__idle-title">{m.press.idleTitle}</p>
                    <p>{m.press.idleBody}</p>
                  </div>
                )}

                {busy && (
                  <div className="typeset" aria-hidden="true">
                    <span className="typeset__line typeset__line--head" />
                    <span className="typeset__line" />
                    <span className="typeset__line" />
                    <span className="typeset__line typeset__line--short" />
                    <span className="typeset__line" />
                  </div>
                )}

                {rootQuestion !== null && (
                  <section className="question" aria-labelledby="zip-root-heading" tabIndex={-1} ref={errorRef}>
                    <h2 id="zip-root-heading" className="section-title">{m.zipRoot.heading}</h2>
                    <p>{m.zipRoot.question(rootQuestion)}</p>
                    <div className="question__actions">
                      <button type="button" className="button" onClick={() => lastZip.current && scanZip(lastZip.current, 'strip')}>
                        {m.zipRoot.strip}
                      </button>
                      <button type="button" className="button" onClick={() => lastZip.current && scanZip(lastZip.current, 'keep')}>
                        {m.zipRoot.keep}
                      </button>
                    </div>
                  </section>
                )}

                {view.kind === 'error' && rootQuestion === null && (
                  <div className="alert" role="alert" tabIndex={-1} ref={errorRef}>
                    <p>{describeError(view.error, m, locale)}</p>
                  </div>
                )}

                {view.kind === 'done' && (
                  // Keyed by edition, so every scan's sheet is printed (and revealed) afresh.
                  <div className="printed" key={view.edition}>
                    <Notices
                      ref={noticesHeading}
                      outcome={view.outcome}
                      m={m}
                      locale={locale}
                      today={today}
                      onPlan={setPlanFor}
                      onReset={() => setView({ kind: 'idle' })}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>

        <footer className="colophon">
          <p>{m.footer.sources}</p>
          <p>{m.footer.privacy}</p>
          <p>{m.footer.made}</p>
        </footer>
      </div>

      {planFor !== null && <MigrationDialog finding={planFor} m={m} onClose={() => setPlanFor(null)} />}
    </div>
  );
}
