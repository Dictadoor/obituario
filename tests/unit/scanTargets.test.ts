/**
 * Obituario – isScanTarget guard.
 *
 * The browser tree transport only downloads paths for which isScanTarget is
 * true. If it ever rejected a file a scanner reads, that declaration would be
 * silently missed. These tests make each scanner prove the filter keeps its files.
 */

import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { NodeFileReader } from '../../src/adapters/NodeFileReader.js';
import { isScanTarget } from '../../src/core/scanTargets.js';
import { runAllScanners } from '../../src/core/scanners/index.js';
import type { FileEntry } from '../../src/core/ports.js';

const enc = new TextEncoder();
const entry = (path: string, content: string): FileEntry => {
  const bytes = enc.encode(content);
  return { path, size: bytes.length, read: async () => bytes };
};

/** One declaration per supported file kind, each of which some scanner reads. */
const DECLARATIONS: Array<[string, string]> = [
  ['.nvmrc', '20\n'],
  ['.node-version', '20\n'],
  ['package.json', '{"engines":{"node":">=20"}}'],
  ['.python-version', '3.12\n'],
  ['Pipfile', 'python_version = "3.12"\n'],
  ['pyproject.toml', 'requires-python = ">=3.12"\n'],
  ['runtime.txt', 'python-3.12.1\n'],
  ['go.mod', 'module m\n\ngo 1.22\n'],
  ['.ruby-version', '3.3.0\n'],
  ['Gemfile', "ruby '3.3.0'\n"],
  ['App.csproj', '<TargetFramework>net8.0</TargetFramework>\n'],
  ['global.json', '{"sdk":{"version":"8.0.100"}}'],
  ['Directory.Build.props', '<TargetFramework>net8.0</TargetFramework>\n'],
  ['Dockerfile', 'FROM ubuntu:22.04\n'],
  ['Dockerfile.prod', 'FROM ubuntu:22.04\n'],
  ['docker-compose.yml', 'services:\n  a:\n    image: postgres:16\n'],
  ['docker-compose.override.yaml', 'services:\n  a:\n    image: postgres:16\n'],
  ['compose.yaml', 'services:\n  a:\n    image: "postgres:16" # quoted\n'],
  ['compose.yml', 'services:\n  a:\n    image: node:18.20.8-alpine\n'],
  ['deploy/compose.override.yml', 'services:\n  a:\n    image: postgres:16\n'],
  ['Dockerfile', 'FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base\n'],
  ['.github/workflows/ci.yml', 'jobs:\n  t:\n    runs-on: ubuntu-22.04\n'],
  ['.github/workflows/release.yaml', 'jobs:\n  t:\n    runs-on: ubuntu-22.04\n'],
  ['template.yaml', '      Runtime: nodejs20.x\n'],
  ['template.yml', '      Runtime: nodejs20.x\n'],
  ['serverless.yml', '  runtime: nodejs20.x\n'],
  ['serverless.yaml', '  runtime: nodejs20.x\n'],
  ['infra/main.tf', '  runtime = "nodejs20.x"\n'],
  ['lib/stack.ts', 'runtime: lambda.Runtime.NODEJS_20_X,\n'],
  ['src/a.js', 'const m = "text-davinci-003";\n'],
  ['src/a.py', 'm = "claude-instant-1.2"\n'],
  ['config.json', '{"model":"gemini-2.0-flash"}'],
  ['.env', 'MODEL="text-davinci-003"\n'],
];

describe('isScanTarget', () => {
  it.each(DECLARATIONS)('keeps %s, which a scanner reads', async (path, content) => {
    const found = await runAllScanners([entry(path, content)]);
    expect(found.length, `fixture for ${path} must produce a finding`).toBeGreaterThan(0);
    expect(isScanTarget(path)).toBe(true);
  });

  it('keeps every file that yields a finding in tests/fixtures/sample-repo', async () => {
    const root = fileURLToPath(new URL('../fixtures/sample-repo', import.meta.url));
    const files = await new NodeFileReader(root).list();
    for (const file of files) {
      const found = await runAllScanners([file]);
      if (found.length > 0) expect(isScanTarget(file.path), file.path).toBe(true);
    }
  });

  it.each(['README.md', 'docs/guide.md', 'logo.png', 'style.css', 'font.woff2', 'LICENSE', 'Makefile'])(
    'skips %s, which no scanner reads',
    async path => {
      expect(await runAllScanners([entry(path, 'text-davinci-003 FROM ubuntu:22.04 go 1.22')])).toHaveLength(0);
      expect(isScanTarget(path)).toBe(false);
    },
  );
});
