import { useEffect, type SyntheticEvent } from 'react';
import { decorUrl } from '../decor/assets.js';
import type { Messages } from '../i18n.js';

/** The curtain opens by itself after this long, if the reader has not entered already. */
export const INTRO_AUTO_OPEN_MS = 2500;

interface IntroProps {
  m: Messages;
  exiting: boolean;
  onEnter: () => void;
}

/** Starts an illustration's entrance only once it is decoded, so nothing pops in half drawn. */
function revealWhenDecoded(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget;
  void image.decode().catch(() => {}).then(() => {
    image.classList.add('intro__asset--ready');
    if (image.parentElement?.classList.contains('intro__thread')) {
      image.parentElement.classList.add('intro__thread--ready');
    }
  });
}

/**
 * A short, skippable curtain before the press appears. "Enter the press" has
 * focus from the first frame, so Enter or Space opens it at once; Escape does
 * too. It opens by itself after INTRO_AUTO_OPEN_MS. The illustrations are
 * decorative and hidden from assistive technology.
 */
export function Intro({ m, exiting, onEnter }: IntroProps) {
  useEffect(() => {
    if (exiting) return;
    const timer = window.setTimeout(onEnter, INTRO_AUTO_OPEN_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onEnter();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [exiting, onEnter]);

  return (
    <section className={exiting ? 'intro intro--exit' : 'intro'} aria-labelledby="intro-title" aria-hidden={exiting}>
      <div className="intro__curtain" aria-hidden="true">
        <span className="intro__curtain-half intro__curtain-half--left" />
        <span className="intro__curtain-half intro__curtain-half--right" />
      </div>
      <div className="intro__scene" aria-hidden="true">
        <img className="intro__cloud intro__cloud--back" src={decorUrl('cloud')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__cloud intro__cloud--front" src={decorUrl('cloud')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__ghost" src={decorUrl('ghost')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__mummy" src={decorUrl('mummy')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__raven" src={decorUrl('raven')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__skeleton" src={decorUrl('skeleton')} alt="" onLoad={revealWhenDecoded} />
        <img className="intro__bat" src={decorUrl('bat')} alt="" onLoad={revealWhenDecoded} />
        <span className="intro__thread intro__thread--left"><img src={decorUrl('spider')} alt="" onLoad={revealWhenDecoded} /></span>
        <span className="intro__thread intro__thread--right"><img src={decorUrl('spider')} alt="" onLoad={revealWhenDecoded} /></span>
      </div>
      <div className="intro__content">
        <p className="intro__eyebrow">{m.intro.eyebrow}</p>
        <h1 id="intro-title" className="intro__title">{m.title}</h1>
        <p className="intro__copy">{m.intro.copy}</p>
        <button className="intro__enter" type="button" onClick={onEnter} disabled={exiting} autoFocus>
          {m.intro.enter}
        </button>
      </div>
    </section>
  );
}
