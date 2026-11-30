/**
 * Obituario – Integration test for the orchestrator
 *
 * Runs scanRepo() against an in-memory multi-ecosystem repo fixture.
 * All HTTP is stubbed; no real network calls.
 * Verifies the full pipeline: file listing → exclusion → scanning →
 * merging → EOL lookup → evaluation → migration plan → hook context.
 *
 * Product slug alignment:
 *   nodeScanner   → product "nodejs"      (endoflife.date slug)
 *   dockerScanner → image name mapped to its endoflife.date slug ("node" → "nodejs")
 *   lambdaScanner → product "aws-lambda", cycle = raw runtime ID
 *                   (endoflife.date: GET /api/aws-lambda/{cycle}.json)
 *   goScanner     → product "go"
 *
 * Lambda EOL data comes from the live endoflife.date aws-lambda dataset,
 * NOT from the static aiModelCalendar.  The HTTP stub mirrors the real
 * endoflife.date response shape, including separate `eol` and `support` fields.
 *
 * endoflife.date aws-lambda row shape:
 *   { cycle: "nodejs18.x", eol: "2025-09-30", support: "2025-09-30",
 *     latest: "nodejs18.x", lts: false, releaseDate: "2022-11-14" }
 * The stub dates below are explicit test fixtures, not claims about AWS policy.
 */

import { describe, it, expect } from 'vitest';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { FileEntry, FileReader, HttpClient, Clock } from '../../src/core/ports.js';

// ─── helpers ────────────────────────────────────────────────────────────────

const enc = new TextEncoder();

function textEntry(path: string, content: string): FileEntry {
  const bytes = enc.encode(content);
  return { path, size: bytes.length, read: async () => bytes };
}

function makeReader(entries: FileEntry[]): FileReader {
  return { list: async () => entries };
}

/** Fixed clock: 2026-11-01 UTC */
const FIXED_CLOCK: Clock = { now: () => new Date('2026-11-01T00:00:00Z') };

/**
 * HTTP stub responses keyed by URL substring.
 *
 * Relative to fixed clock 2026-11-01:
 *   nodejs/18             → dead        eolDate 2025-04-30 (185 days past)
 *   python/3.11           → endangered  eolDate 2027-10-31 (364 days away ≤ 365)
 *   ubuntu/22.04          → endangered  eolDate 2027-04-01 (~151 days away > 90)
 *   go/1.21               → 404         → unknown
 *   aws-lambda/nodejs18.x → dead        eol 2025-09-30, support 2025-09-30
 *   aws-lambda/nodejs22.x → alive       eol: false (no EOL planned)
 */
const EOL_RESPONSES: Record<string, unknown> = {
  'nodejs/18.json':    { eol: '2025-04-30', latest: '18.20.0', lts: true },
  'python/3.11.json':  { eol: '2027-10-31', latest: '3.11.11' },
  'ubuntu/22.04.json': { eol: '2027-04-01', latest: '22.04.5' },
  // go/1.21 intentionally absent → 404 → unknown

  'aws-lambda/nodejs18.x.json': {
    cycle: 'nodejs18.x',
    eol: '2025-09-30',
    support: '2025-09-30',
    latest: 'nodejs18.x',
    lts: false,
    releaseDate: '2022-11-14',
  },
  'aws-lambda/nodejs22.x.json': {
    cycle: 'nodejs22.x',
    eol: false,
    support: false,
    latest: 'nodejs22.x',
    lts: false,
    releaseDate: '2024-05-02',
  },
};

function makeHttp(): HttpClient {
  return {
    get: async (url: string) => {
      const key = Object.keys(EOL_RESPONSES).find(k => url.includes(k));
      if (key) {
        const body = EOL_RESPONSES[key];
        return { ok: true, status: 200, json: async () => body };
      }
      return { ok: false, status: 404, json: async () => null };
    },
  };
}

/** Minimal multi-ecosystem in-memory repo. */
function makeFixtureRepo(): FileEntry[] {
  return [
    // nodejs 18 (dead: eolDate 2025-04-30 before fixed clock 2026-11-01)
    textEntry('.nvmrc', '18.20.0\n'),

    // python 3.11 (endangered: 364 days until 2027-10-31)
    textEntry('.python-version', '3.11.4\n'),

    // go 1.21 (no EOL data → unknown)
    textEntry('go.mod', 'module example.com/app\n\ngo 1.21\n'),

    // docker ubuntu:22.04 (endangered: ~151 days until 2027-04-01)
    textEntry('Dockerfile', 'FROM ubuntu:22.04\nWORKDIR /app\n'),

    // github-actions ubuntu-22.04 runner + actions/checkout@v3
    textEntry(
      '.github/workflows/ci.yml',
      'jobs:\n  test:\n    runs-on: ubuntu-22.04\n    steps:\n      - uses: actions/checkout@v3\n',
    ),

    // aws-lambda nodejs18.x (resolved via endoflife.date HTTP, not static calendar)
    textEntry(
      'template.yaml',
      'Resources:\n  Fn:\n    Type: AWS::Serverless::Function\n    Properties:\n      Runtime: nodejs18.x\n',
    ),

    // Excluded: lockfile
    textEntry('package-lock.json', '{"lockfileVersion":3}'),

    // Excluded: node_modules
    textEntry('node_modules/lodash/index.js', 'module.exports = {};'),

    // Excluded: oversized file
    { path: 'data/huge.bin', size: 2_000_000, read: async () => enc.encode('x') },
  ];
}

// ─── tests ──────────────────────────────────────────────────────────────────

describe('orchestrator – scanRepo()', () => {
  it('returns a ScanResult with all required shape properties', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    expect(result).toHaveProperty('summary');
    expect(result).toHaveProperty('findings');
    expect(result).toHaveProperty('hookContext');
    expect(result.summary).toHaveProperty('scannedAt');
    expect(result.summary).toHaveProperty('totalArtifacts');
    expect(result.summary).toHaveProperty('byStatus');
  });

  it('scannedAt matches the injected fixed clock', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    expect(result.summary.scannedAt).toBe('2026-11-01T00:00:00.000Z');
  });

  it('detects nodejs 18 as dead (product "nodejs", ecosystem "nodejs")', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(
      f => f.artifact.product === 'nodejs' && f.artifact.ecosystem === 'nodejs',
    );
    expect(finding).toBeDefined();
    expect(finding?.status).toBe('dead');
    expect(finding?.daysUntilEol).toBeLessThan(0);
  });

  it('detects aws-lambda nodejs18.x as dead via endoflife.date HTTP stub, keeping eol and support', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(
      f => f.artifact.product === 'aws-lambda' && f.artifact.cycle === 'nodejs18.x',
    );
    expect(finding).toBeDefined();
    expect(finding?.eolInfo.eolDate).toBe('2025-09-30');
    expect(finding?.eolInfo.supportDate).toBe('2025-09-30');
    expect(finding?.status).toBe('dead');
    expect(finding?.daysUntilEol).toBeLessThan(0);
    expect(finding?.migrationPlan).toMatch(/SHALL/);

    // Restored guardrail: the HTTP-backed finding cites the official AWS runtime
    // support policy (originally asserted as toContain('aws.amazon.com')).
    const awsPolicyUrl = 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html';
    expect(finding?.eolInfo.sourceUrl).toContain('aws.amazon.com');
    expect(finding?.eolInfo.sourceUrl).toBe(awsPolicyUrl);
    // The user-facing migration plan carries the same citation.
    expect(finding?.migrationPlan).toContain(awsPolicyUrl);
  });

  it('non-Lambda HTTP findings cite their endoflife.date product page', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const node = result.findings.find(
      f => f.artifact.product === 'nodejs' && f.artifact.ecosystem === 'nodejs',
    );
    expect(node?.eolInfo.sourceUrl).toBe('https://endoflife.date/nodejs');
    // Unknown results have no data and therefore no invented citation.
    const go = result.findings.find(f => f.artifact.product === 'go');
    expect(go?.status).toBe('unknown');
    expect(go?.eolInfo.sourceUrl).toBeUndefined();
  });

  it('aws-lambda nodejs22.x (same Node.js family) is alive via endoflife.date HTTP', async () => {
    const result = await scanRepo({
      fileReader: makeReader([
        textEntry(
          'template.yaml',
          'Resources:\n  Fn:\n    Type: AWS::Serverless::Function\n    Properties:\n      Runtime: nodejs22.x\n',
        ),
      ]),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(
      f => f.artifact.product === 'aws-lambda' && f.artifact.cycle === 'nodejs22.x',
    );
    expect(finding).toBeDefined();
    expect(finding?.status).toBe('alive');
    expect(finding?.eolInfo.noEolPlanned).toBe(true);
  });

  it('detects go 1.21 as unknown (no EOL data, 404)', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(f => f.artifact.product === 'go');
    expect(finding).toBeDefined();
    expect(finding?.status).toBe('unknown');
    expect(finding?.daysUntilEol).toBeNull();
  });

  it('byStatus counts sum to totalArtifacts', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const { byStatus, totalArtifacts } = result.summary;
    const sum = Object.values(byStatus).reduce((a, b) => a + b, 0);
    expect(sum).toBe(totalArtifacts);
    expect(totalArtifacts).toBe(result.findings.length);
  });

  it('excludes package-lock.json from findings', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const files = result.findings.flatMap(f => f.artifact.locations.map(l => l.file));
    expect(files).not.toContain('package-lock.json');
  });

  it('excludes files inside node_modules from findings', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const files = result.findings.flatMap(f => f.artifact.locations.map(l => l.file));
    expect(files.some(f => f.includes('node_modules'))).toBe(false);
  });

  it('excludes the oversized file from findings', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const files = result.findings.flatMap(f => f.artifact.locations.map(l => l.file));
    expect(files).not.toContain('data/huge.bin');
  });

  it('every finding has a non-empty migrationPlan containing SHALL', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    for (const finding of result.findings) {
      expect(
        finding.migrationPlan.length,
        `empty plan for ${finding.artifact.product} ${finding.artifact.cycle}`,
      ).toBeGreaterThan(0);
      expect(
        finding.migrationPlan,
        `no SHALL for ${finding.artifact.product} ${finding.artifact.cycle}`,
      ).toMatch(/SHALL/);
    }
  });

  it('hookContext is valid JSON ≤ 512 chars with dead/critical/top keys', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    expect(result.hookContext.length).toBeLessThanOrEqual(512);
    const parsed = JSON.parse(result.hookContext);
    expect(parsed).toHaveProperty('dead');
    expect(parsed).toHaveProperty('critical');
    expect(parsed).toHaveProperty('top');
  });

  it('dead findings appear in hookContext.top with p/c/f fields', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    const payload = JSON.parse(result.hookContext);
    if (payload.dead > 0) {
      expect(payload.top.length).toBeGreaterThan(0);
      expect(payload.top[0]).toHaveProperty('p');
      expect(payload.top[0]).toHaveProperty('c');
      expect(payload.top[0]).toHaveProperty('f');
    }
  });

  it('every finding location has a positive line number', async () => {
    const result = await scanRepo({
      fileReader: makeReader(makeFixtureRepo()),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    for (const finding of result.findings) {
      for (const loc of finding.artifact.locations) {
        expect(loc.line, `${loc.file} line`).toBeGreaterThan(0);
      }
    }
  });

  it('empty repo returns zero findings', async () => {
    const result = await scanRepo({
      fileReader: makeReader([]),
      httpClient: makeHttp(),
      clock: FIXED_CLOCK,
    });
    expect(result.findings).toHaveLength(0);
    expect(result.summary.totalArtifacts).toBe(0);
  });

  it('eol:true from HTTP stub → dead status (deadWithUnknownDate path)', async () => {
    const http: HttpClient = {
      get: async () => ({ ok: true, status: 200, json: async () => ({ eol: true, latest: '3.0' }) }),
    };
    const result = await scanRepo({
      fileReader: makeReader([textEntry('go.mod', 'module m\n\ngo 1.11\n')]),
      httpClient: http,
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(f => f.artifact.product === 'go');
    expect(finding?.status).toBe('dead');
    expect(finding?.daysUntilEol).toBeNull();
  });

  it('eol:false from HTTP stub → alive status (noEolPlanned path)', async () => {
    const http: HttpClient = {
      get: async () => ({ ok: true, status: 200, json: async () => ({ eol: false, latest: '1.23' }) }),
    };
    const result = await scanRepo({
      fileReader: makeReader([textEntry('go.mod', 'module m\n\ngo 1.23\n')]),
      httpClient: http,
      clock: FIXED_CLOCK,
    });
    const finding = result.findings.find(f => f.artifact.product === 'go');
    expect(finding?.status).toBe('alive');
  });
});
