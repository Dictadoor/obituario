import { useCallback, useEffect, useRef, useState } from 'react';
import type { Finding } from '../core/models.js';
import { Masthead } from './components/Masthead.js';
import { MigrationDialog } from './components/MigrationDialog.js';
import { Notices } from './components/Notices.js';
import { ScanForm } from './components/ScanForm.js';
import { describeError, formatDate, isoDay } from './format.js';
import { detectLocale, MESSAGES, readStoredLocale, storeLocale, type Locale } from './i18n.js';
import type { LocalFile, Phase, ScanOutcome, ScanServices } from './types.js';

export interface AppProps {
  services: ScanServices;
  /** Wall clock for the masthead date and support-date wording. */
  now?: () => Date;
  storage?: Storage | undefined;
  languages?: readonly string[];
}

type View =
  | { kind: 'idle' }
  | { kind: 'busy'; phase: Phase }
  | { kind: 'done'; outcome: ScanOutcome }
  | { kind: 'error'; error: unknown };

export function App({ services, now = () => new Date(), storage, languages }: AppProps) {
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
      outcome => { if (run.current === id) setView({ kind: 'done', outcome }); },
      error => { if (run.current === id) setView({ kind: 'error', error }); },
    );
  }, []);

  const busy = view.kind === 'busy';

  return (
    <div className="page">
      <a className="skip-link" href="#main">{m.skipLink}</a>
      <div className="sheet">
        <Masthead m={m} locale={locale} date={formatDate(today, locale)} onLocale={chooseLocale} />

        <main id="main" tabIndex={-1}>
          <ScanForm
            m={m}
            busy={busy}
            onGitHub={url => start(onPhase => services.github(url, onPhase))}
            onZip={(file: LocalFile) => start(onPhase => services.zip(file, onPhase))}
            onFolder={(files: LocalFile[]) => start(onPhase => services.folder(files, onPhase))}
            onDemo={() => start(() => services.demo())}
          />

          <p className="status-line" role="status" aria-live="polite">
            {view.kind === 'busy' ? m.phase[view.phase] : ''}
          </p>

          {view.kind === 'error' && (
            <div className="alert" role="alert" tabIndex={-1} ref={errorRef}>
              <p>{describeError(view.error, m, locale)}</p>
            </div>
          )}

          {view.kind === 'done' && (
            <Notices
              ref={noticesHeading}
              outcome={view.outcome}
              m={m}
              locale={locale}
              today={today}
              onPlan={setPlanFor}
              onReset={() => setView({ kind: 'idle' })}
            />
          )}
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
