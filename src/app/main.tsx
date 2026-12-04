/**
 * Obituario – browser entry point.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { claimIntro, Experience } from './Experience.js';
import { repoFromSearch } from './deepLink.js';
import { detectLocale, MESSAGES, readStoredLocale } from './i18n.js';
import { createScanServices } from './scanService.js';
import './styles.css';

function safeStorage(kind: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return window[kind];
  } catch {
    return undefined;
  }
}

const root = document.getElementById('root');
if (root === null) throw new Error('Root element not found');

const storage = safeStorage('localStorage');
const initialRepo = repoFromSearch(window.location.search);
const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const showIntro = claimIntro({ deepLink: initialRepo !== null, reducedMotion, session: safeStorage('sessionStorage') });
// The intro speaks the language the press will open in.
const introMessages = MESSAGES[readStoredLocale(storage) ?? detectLocale(navigator.languages)];

createRoot(root).render(
  <StrictMode>
    <Experience showIntro={showIntro} m={introMessages}>
      <App
        services={createScanServices()}
        storage={storage}
        languages={navigator.languages}
        initialRepo={initialRepo}
        replaceSearch={search => window.history.replaceState(null, '', search)}
      />
    </Experience>
  </StrictMode>,
);
