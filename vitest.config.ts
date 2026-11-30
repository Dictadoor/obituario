import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
      '@adapters': resolve(__dirname, 'src/adapters'),
    },
  },
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'tests/contracts/scanner.contract.ts'],
    coverage: {
      provider: 'v8',
      // The UI and CLI are measured too. Only the two thin entry points are excluded.
      include: ['src/core/**', 'src/adapters/**', 'src/app/**', 'src/cli/**', 'src/mcp/**'],
      exclude: ['src/app/main.tsx', 'src/app/vite-env.d.ts', 'src/cli/obituario.ts', 'src/mcp/server.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
      },
      reporter: ['text', 'lcov', 'html', 'json-summary'],
    },
  },
});
