import type { CSSProperties, SyntheticEvent } from 'react';
import { decorUrl, type DecorSlot } from '../decor/assets.js';

/** Hides a slot whose file is missing, so a removed illustration leaves no broken-image icon. */
function hideOnError(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = true;
}

interface DecorImageProps {
  slot: DecorSlot;
  className?: string;
}

/** One decorative illustration. Never carries meaning: empty alt and hidden from assistive technology. */
export function DecorImage({ slot, className }: DecorImageProps) {
  return (
    <img
      src={decorUrl(slot)}
      alt=""
      aria-hidden="true"
      className={className === undefined ? 'decor' : `decor ${className}`}
      decoding="async"
      draggable={false}
      onError={hideOnError}
    />
  );
}

/** CSS custom properties for tiled textures, so the stylesheet never hard-codes an asset path. */
export function decorStyle(): CSSProperties {
  return { '--decor-grain': `url("${decorUrl('paperGrain')}")` } as CSSProperties;
}

/**
 * The corner illustrations of the press, plus the "rough ink" SVG filter that
 * the nameplate, stamps and countdown headlines use. Purely decorative.
 */
export function PressDecor() {
  return (
    <div className="press__decor" aria-hidden="true">
      <DecorImage slot="cobwebLeft" className="decor--cobweb-left" />
      <DecorImage slot="cobwebRight" className="decor--cobweb-right" />
      <DecorImage slot="pumpkin" className="decor--pumpkin" />
      <svg className="press__filters" width="0" height="0" focusable="false">
        <filter id="rough-ink" x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
    </div>
  );
}
