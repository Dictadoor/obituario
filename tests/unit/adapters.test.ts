/**
 * Obituario – default I/O adapters: SystemClock, FetchHttpClient, NodeFileReader.
 *
 * NodeFileReader is exercised against the on-disk fixture tests/fixtures/sample-repo,
 * then driven through scanRepo so the whole local-directory path is covered.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { FetchHttpClient } from '../../src/adapters/FetchHttpClient.js';
import { NodeFileReader } from '../../src/adapters/NodeFileReader.js';
import { SystemClock } from '../../src/adapters/SystemClock.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { Clock, HttpClient } from '../../src/core/ports.js';

const SAMPLE_REPO = fileURLToPath(new URL('../fixtures/sample-repo', import.meta.url));

describe('SystemClock', () => {
  it('returns the current time', () => {
    const before = Date.now();
    const now = new SystemClock().now().getTime();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});

describe('FetchHttpClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('wraps the global fetch and exposes ok, status and json()', async () => {
    const fetchStub = vi.fn(
      async (_url: string) => new Response(JSON.stringify({ eol: '2030-01-01' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchStub);

    const response = await new FetchHttpClient().get('https://endoflife.date/api/nodejs/20.json');
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0]?.[0]).toBe('https://endoflife.date/api/nodejs/20.json');
    expect(response.ok).toBe(true);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ eol: '2030-01-01' });
  });

  it('reports a non-2xx response as ok=false with its status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })));
    const response = await new FetchHttpClient().get('https://endoflife.date/api/nope/1.json');
    expect(response.ok).toBe(false);
    expect(response.status).toBe(404);
  });
});

describe('NodeFileReader on tests/fixtures/sample-repo', () => {
  it('lists files with repo-relative forward-slash paths and real sizes', async () => {
    const files = await new NodeFileReader(SAMPLE_REPO).list();
    const paths = files.map(f => f.path).sort();
    expect(paths).toContain('.nvmrc');
    expect(paths).toContain('go.mod');
    expect(paths).toContain('.github/workflows/ci.yml');
    expect(paths.every(p => !p.includes('\\'))).toBe(true);
    expect(files.every(f => f.size > 0)).toBe(true);
  });

  it('reads file content as bytes', async () => {
    const files = await new NodeFileReader(SAMPLE_REPO).list();
    const nvmrc = files.find(f => f.path === '.nvmrc');
    expect(new TextDecoder().decode(await nvmrc?.read()).trim()).toBe('18.20.0');
  });

  it('rejects when the directory does not exist', async () => {
    await expect(new NodeFileReader(`${SAMPLE_REPO}-missing`).list()).rejects.toThrow();
  });

  it('does not descend into excluded directories (vendor/legacy/go.mod is never listed)', async () => {
    const files = await new NodeFileReader(SAMPLE_REPO).list();
    expect(files.some(f => f.path.startsWith('vendor/'))).toBe(false);
  });

  describe('through scanRepo', () => {
    const clock: Clock = { now: () => new Date('2026-11-01T00:00:00Z') };
    const noData: HttpClient = { get: async () => ({ ok: false, status: 404, json: async () => null }) };

    it('finds every ecosystem declared in the fixture with exact file:line', async () => {
      const result = await scanRepo({ fileReader: new NodeFileReader(SAMPLE_REPO), httpClient: noData, clock });
      const byKey = new Map(
        result.findings.map(f => [`${f.artifact.ecosystem}:${f.artifact.product}:${f.artifact.cycle}`, f]),
      );
      const where = (key: string) =>
        byKey.get(key)?.artifact.locations.map(l => `${l.file}:${l.line}`).sort();

      expect(where('nodejs:nodejs:18')).toEqual(['.nvmrc:1']);
      // CHANGED: engines.node ">=16.0.0" is a minimum, so it is a requirement, never cycle 16.
      expect(where('nodejs:nodejs:16')).toBeUndefined();
      expect(result.requirements).toEqual([
        { ecosystem: 'nodejs', product: 'nodejs', constraint: '>=16.0.0', locations: [{ file: 'package.json', line: 5, raw: '>=16.0.0', evidence: 'requirement' }] },
      ]);
      expect(where('python:python:3.11')).toEqual(['.python-version:1']);
      expect(where('go:go:1.21')).toEqual(['go.mod:3']);
      expect(where('ruby:ruby:3.2')).toEqual(['.ruby-version:1']);
      // CHANGED from 'dotnet:dotnet:8.0' and 'docker:node:18': canonical endoflife.date ids.
      expect(where('dotnet:dotnet:8')).toEqual(['global.json:3']);
      expect(where('docker:nodejs:18')).toEqual(['Dockerfile:1', 'Dockerfile:6']);
      expect(where('github-actions:ubuntu:22.04')).toEqual(['.github/workflows/ci.yml:10']);
      expect(where('aws-lambda:aws-lambda:nodejs18.x')).toEqual(['template.yaml:8']);
    });

    it('marks everything unknown when no lifecycle data is available', async () => {
      const result = await scanRepo({ fileReader: new NodeFileReader(SAMPLE_REPO), httpClient: noData, clock });
      expect(result.findings.length).toBeGreaterThan(0);
      expect(result.findings.every(f => f.status === 'unknown')).toBe(true);
      expect(result.summary.byStatus.unknown).toBe(result.summary.totalArtifacts);
    });
  });
});
