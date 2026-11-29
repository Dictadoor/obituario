/**
 * Obituario – React entry point (Phase C placeholder)
 * The candlelit broadsheet UI will be built in Phase C.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';

function App(): React.JSX.Element {
  return (
    <main style={{ fontFamily: 'serif', padding: '2rem', color: '#1a1a1a' }}>
      <h1>☠ Obituario</h1>
      <p>Candlelit broadsheet of premonitions for dependencies.</p>
      <p>
        <em>UI coming in Phase C. Core scanning engine is ready.</em>
      </p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
createRoot(root).render(<App />);
