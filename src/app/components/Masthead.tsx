import type { Locale, Messages } from '../i18n.js';
import { LOCALES } from '../i18n.js';
import { DecorImage } from './Decor.js';

interface MastheadProps {
  m: Messages;
  locale: Locale;
  date: string;
  onLocale: (locale: Locale) => void;
}

/** The press's cast-iron nameplate, with the edition date and the language toggle on a brass strip beneath it. */
export function Masthead({ m, locale, date, onLocale }: MastheadProps) {
  return (
    <header className="masthead">
      <div className="nameplate">
        <DecorImage slot="flourish" className="decor--flourish decor--flourish-left" />
        <div className="nameplate__plate">
          <h1 className="nameplate__title">{m.title}</h1>
          <p className="nameplate__tagline">{m.tagline}</p>
        </div>
        <DecorImage slot="flourish" className="decor--flourish decor--flourish-right" />
      </div>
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
    </header>
  );
}
