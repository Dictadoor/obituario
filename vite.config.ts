import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  // GitHub Pages serves this project under /obituario/. CI sets VITE_BASE; local dev uses "/".
  base: process.env['VITE_BASE'] ?? '/',
  plugins: [react()],
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
      '@adapters': resolve(__dirname, 'src/adapters'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
