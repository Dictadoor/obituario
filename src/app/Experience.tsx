/**
 * Obituario – the opening curtain in front of the app.
 *
 * The intro plays once per browser tab, on the homepage only. A shared ?repo=
 * link opens its result directly, and readers who ask for reduced motion go
 * straight to the press. While the curtain is up, the app behind it is inert
 * and hidden from assistive technology; when it opens, focus moves to the
 * app's main content.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Intro } from './components/Intro.js';
import type { Messages } from './i18n.js';

export const INTRO_SEEN_KEY = 'obituario.intro.seen';
/** How long the curtain takes to open, matching the exit animations in styles.css. */
export const INTRO_EXIT_MS = 1450;

export interface IntroConditions {
  /** A ?repo= link was opened. */
  deepLink: boolean;
  reducedMotion: boolean;
  /** Per-tab storage (sessionStorage); may be missing or throw. */
  session: Pick<Storage, 'getItem' | 'setItem'> | undefined;
}

/** True when the intro should play, and records that it has, so the tab sees it once. */
export function claimIntro({ deepLink, reducedMotion, session }: IntroConditions): boolean {
  if (deepLink || reducedMotion) return false;
  try {
    if (session?.getItem(INTRO_SEEN_KEY) === '1') return false;
    session?.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Without storage the intro may play again on reload; that is harmless.
  }
  return true;
}

interface ExperienceProps {
  /** Decided once, before the first render, with claimIntro. */
  showIntro: boolean;
  m: Messages;
  children: ReactNode;
}

export function Experience({ showIntro, m, children }: ExperienceProps) {
  const dashboard = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'intro' | 'opening' | 'app'>(showIntro ? 'intro' : 'app');

  useEffect(() => {
    if (dashboard.current !== null) dashboard.current.inert = phase !== 'app';
  }, [phase]);

  const enter = useCallback(() => {
    setPhase(current => (current === 'intro' ? 'opening' : current));
  }, []);

  useEffect(() => {
    if (phase !== 'opening') return;
    const timer = window.setTimeout(() => setPhase('app'), INTRO_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'app' && showIntro) document.getElementById('main')?.focus({ preventScroll: true });
  }, [phase, showIntro]);

  const classes = ['experience__dashboard'];
  if (phase === 'intro') classes.push('experience__dashboard--waiting');
  if (phase === 'opening') classes.push('experience__dashboard--opening');

  return (
    <>
      <div ref={dashboard} className={classes.join(' ')} aria-hidden={phase === 'app' ? undefined : true}>
        {children}
      </div>
      {phase !== 'app' && <Intro m={m} exiting={phase === 'opening'} onEnter={enter} />}
    </>
  );
}
