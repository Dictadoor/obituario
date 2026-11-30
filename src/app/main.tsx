/**
 * Obituario – browser entry point.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { repoFromSearch } from './deepLink.js';
import { createScanServices } from './scanService.js';
import './styles.css';

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const root = document.getElementById('root');
if (root === null) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <App
      services={createScanServices()}
      storage={safeStorage()}
      languages={navigator.languages}
      initialRepo={repoFromSearch(window.location.search)}
      replaceSearch={search => window.history.replaceState(null, '', search)}
    />
  </StrictMode>,
);
