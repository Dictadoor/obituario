import type { Locale, Messages } from '../i18n.js';
import { LOCALES } from '../i18n.js';

interface MastheadProps {
  m: Messages;
  locale: Locale;
  date: string;
  onLocale: (locale: Locale) => void;
}

export function Masthead({ m, locale, date, onLocale }: MastheadProps) {
  return (
    <header className="masthead">
      <div className="masthead__bar">
        <p className="masthead__edition">{m.edition(date)}</p>
        <div className="lang" role="group" aria-label={m.languageLabel}>
          {LOCALES.map(code => (
            <button
              key={code}
              type="button"
              lang={code}
              className="lang__button"
              aria-pressed={code === locale}
              onClick={() => onLocale(code)}
            >
              {m.languageNames[code]}
            </button>
          ))}
        </div>
      </div>
      <h1 className="masthead__title">
        <span aria-hidden="true" className="masthead__candle">🕯</span> {m.title}
      </h1>
      <p className="masthead__tagline">{m.tagline}</p>
    </header>
  );
}
