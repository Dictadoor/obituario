/**
 * Obituario – Phase A unit tests
 *
 * Covers: shouldExclude, mergeArtifacts, evaluateEol, buildHookContext,
 *         generateMigrationPlan, createEolFetcher, representative scanner
 *         file/line matches, aiModelCalendar lookups, hookContextReader,
 *         and eolFetcher boolean-eol semantics.
 *
 * No network calls. All file content is declared inline as UTF-8 strings
 * encoded to Uint8Array via TextEncoder.
 *
 * Mapping changes from review (see overnight-report.md §Mapping changes):
 *   nodeScanner     product was "node"       → now "nodejs"  (endoflife.date slug)
 *   lambdaScanner   product was e.g. "node"  → now "aws-lambda"
 *                   cycle  was e.g. "18"     → now "nodejs18.x" (raw runtime ID)
 *   evaluateEol     eol:false used to → unknown; now → alive (noEolPlanned=true)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';

import { shouldExclude } from '../../src/core/exclusions.js';
import { mergeArtifacts } from '../../src/core/merger.js';
import { evaluateEol, CRITICAL_THRESHOLD_DAYS, ENDANGERED_THRESHOLD_DAYS } from '../../src/core/evaluator.js';
import { buildHookContext } from '../../src/core/hookContext.js';
import { generateMigrationPlan } from '../../src/core/migrationPlan.js';
import { createEolFetcher } from '../../src/core/eolFetcher.js';
import { lookupAiModel, AI_MODEL_CALENDAR } from '../../src/core/aiModelCalendar.js';
import { readHookFilePath } from '../../src/core/hookContextReader.js';
import { nodeScanner } from '../../src/core/scanners/nodeScanner.js';
import { pythonScanner } from '../../src/core/scanners/pythonScanner.js';
import { goScanner } from '../../src/core/scanners/goScanner.js';
import { rubyScanner } from '../../src/core/scanners/rubyScanner.js';
import { dotnetScanner } from '../../src/core/scanners/dotnetScanner.js';
import { dotnetCycle } from '../../src/core/dotnetCycle.js';
import { composeImage, dockerScanner, fromImage } from '../../src/core/scanners/dockerScanner.js';
import { actionsScanner } from '../../src/core/scanners/actionsScanner.js';
import { lambdaScanner } from '../../src/core/scanners/lambdaScanner.js';
import { aiModelScanner } from '../../src/core/scanners/aiModelScanner.js';

import type { Artifact, Finding, EolInfo, EolStatus, Requirement } from '../../src/core/models.js';
import { isRequirement } from '../../src/core/versionConstraint.js';
import type { FileEntry, HttpClient } from '../../src/core/ports.js';

// ─── helpers ────────────────────────────────────────────────────────────────

const enc = new TextEncoder();

/** Scanner output that must be versions with one cycle each, never requirements. */
async function artifactsOnly(found: Promise<Array<Artifact | Requirement>>): Promise<Artifact[]> {
  const list = await found;
  for (const item of list) expect(isRequirement(item), 'expected a single-cycle artifact').toBe(false);
  return list as Artifact[];
}

function textEntry(path: string, content: string): FileEntry {
  const bytes = enc.encode(content);
  return { path, size: bytes.length, read: async () => bytes };
}

function fixedClock(isoDate: string) {
  return { now: () => new Date(isoDate) };
}

function stubFinding(
  product: string,
  cycle: string,
  status: EolStatus,
  file = 'src/index.ts',
  line = 1,
): Finding {
  return {
    artifact: {
      ecosystem: 'nodejs',
      product,
      cycle,
      locations: [{ file, line, raw: 'stub' }],
    },
    eolInfo: { eolDate: status === 'unknown' ? null : '2020-01-01' },
    status,
    daysUntilEol: status === 'unknown' ? null : -1000,
    migrationPlan: '',
  };
}

// ─── shouldExclude ──────────────────────────────────────────────────────────

describe('shouldExclude', () => {
  it('passes a normal source file', () => {
    expect(shouldExclude('src/core/models.ts', 500)).toBe(false);
  });

  it('blocks files inside node_modules', () => {
    expect(shouldExclude('node_modules/lodash/index.js', 100)).toBe(true);
  });

  it('blocks deeply nested node_modules', () => {
    expect(shouldExclude('packages/app/node_modules/react/index.js', 100)).toBe(true);
  });

  it('blocks all excluded directory names', () => {
    const dirs = ['.git', 'dist', 'build', '__pycache__', '.venv', 'vendor', 'coverage', '.nyc_output'];
    for (const dir of dirs) {
      expect(shouldExclude(`${dir}/something.js`, 100), `dir=${dir}`).toBe(true);
    }
  });

  it('blocks all lockfiles except package-lock.json', () => {
    // CHANGED: package-lock.json left this list. The npm scanner reads it for the resolved
    // version of each direct dependency; every other lockfile is still skipped.
    expect(shouldExclude('package-lock.json', 100)).toBe(false);
    const locks = [
      'yarn.lock', 'pnpm-lock.yaml',
      'poetry.lock', 'Pipfile.lock', 'Gemfile.lock', 'go.sum',
    ];
    for (const f of locks) {
      expect(shouldExclude(f, 100), `lockfile=${f}`).toBe(true);
    }
  });

  it('blocks *.min.js and *.min.css', () => {
    expect(shouldExclude('static/app.min.js', 100)).toBe(true);
    expect(shouldExclude('static/style.min.css', 100)).toBe(true);
  });

  it('passes a non-minified .js file', () => {
    expect(shouldExclude('src/index.js', 100)).toBe(false);
  });

  it('blocks files over 1 MB', () => {
    expect(shouldExclude('data/huge.bin', 1_048_577)).toBe(true);
  });

  it('passes a file at exactly 1 MB', () => {
    expect(shouldExclude('data/edge.bin', 1_048_576)).toBe(false);
  });

  it('blocks a file containing a null byte', () => {
    const bytes = new Uint8Array([104, 101, 0, 108, 108, 111]); // "hel\0lo"
    expect(shouldExclude('lib/native.so', 6, bytes)).toBe(true);
  });

  it('passes a file with no null bytes', () => {
    const bytes = enc.encode('console.log("hi")');
    expect(shouldExclude('src/hi.js', bytes.length, bytes)).toBe(false);
  });

  it('property – excluded dir always blocked', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('node_modules', '.git', 'dist', 'build', '.venv', 'vendor', 'coverage'),
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => !s.includes('/')),
        (dir, filename) => shouldExclude(`${dir}/${filename}`, 100) === true,
      ),
    );
  });

  it('property – oversized always blocked', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.length > 0 && !s.includes('\0')),
        fc.integer({ min: 1_048_577, max: 100_000_000 }),
        (path, size) => shouldExclude(`src/${path}`, size) === true,
      ),
    );
  });
});

// ─── mergeArtifacts ─────────────────────────────────────────────────────────

describe('mergeArtifacts', () => {
  it('leaves a single artifact unchanged', () => {
    const a: Artifact = {
      ecosystem: 'nodejs', product: 'nodejs', cycle: '20',
      locations: [{ file: '.nvmrc', line: 1, raw: '20' }],
    };
    expect(mergeArtifacts([a])).toHaveLength(1);
  });

  it('merges two artifacts with the same key', () => {
    const a: Artifact = {
      ecosystem: 'nodejs', product: 'nodejs', cycle: '18',
      locations: [{ file: '.nvmrc', line: 1, raw: '18' }],
    };
    const b: Artifact = {
      ecosystem: 'nodejs', product: 'nodejs', cycle: '18',
      locations: [{ file: 'package.json', line: 5, raw: '>=18' }],
    };
    const merged = mergeArtifacts([a, b]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.locations).toHaveLength(2);
  });

  it('keeps different cycles separate', () => {
    const a: Artifact = { ecosystem: 'nodejs', product: 'nodejs', cycle: '18', locations: [{ file: 'a', line: 1, raw: '' }] };
    const b: Artifact = { ecosystem: 'nodejs', product: 'nodejs', cycle: '20', locations: [{ file: 'b', line: 1, raw: '' }] };
    expect(mergeArtifacts([a, b])).toHaveLength(2);
  });

  it('de-duplicates identical (file, line) pairs', () => {
    const loc = { file: '.nvmrc', line: 1, raw: '18' };
    const a: Artifact = { ecosystem: 'nodejs', product: 'nodejs', cycle: '18', locations: [loc] };
    const b: Artifact = { ecosystem: 'nodejs', product: 'nodejs', cycle: '18', locations: [loc] };
    const merged = mergeArtifacts([a, b]);
    expect(merged[0]?.locations).toHaveLength(1);
  });

  it('keeps different ecosystems separate even for same product/cycle', () => {
    const a: Artifact = { ecosystem: 'nodejs', product: 'nodejs', cycle: '18', locations: [{ file: 'a', line: 1, raw: '' }] };
    const b: Artifact = { ecosystem: 'docker', product: 'node', cycle: '18', locations: [{ file: 'b', line: 1, raw: '' }] };
    expect(mergeArtifacts([a, b])).toHaveLength(2);
  });

  it('property – merge never increases artifact count', () => {
    const ecosystems = ['nodejs', 'python', 'go', 'docker'] as const;
    const artifactArb = fc.record({
      ecosystem: fc.constantFrom(...ecosystems),
      product: fc.constantFrom('nodejs', 'python', 'go'),
      cycle: fc.constantFrom('18', '20', '3.11', '3.12', '1.21'),
      locations: fc.array(
        fc.record({
          file: fc.constantFrom('a.txt', 'b.txt', 'c.txt'),
          line: fc.integer({ min: 1, max: 10 }),
          raw: fc.constant(''),
        }),
        { minLength: 1, maxLength: 3 },
      ),
    });
    fc.assert(
      fc.property(fc.array(artifactArb, { minLength: 0, maxLength: 20 }), (artifacts) =>
        mergeArtifacts(artifacts).length <= artifacts.length,
      ),
    );
  });

  it('property – no locations are lost', () => {
    const a: Artifact = {
      ecosystem: 'python', product: 'python', cycle: '3.11',
      locations: [{ file: 'x', line: 1, raw: '' }, { file: 'y', line: 2, raw: '' }],
    };
    const b: Artifact = {
      ecosystem: 'python', product: 'python', cycle: '3.11',
      locations: [{ file: 'z', line: 3, raw: '' }],
    };
    const merged = mergeArtifacts([a, b]);
    expect(merged[0]?.locations).toHaveLength(3);
  });
});

// ─── evaluateEol ────────────────────────────────────────────────────────────

describe('evaluateEol', () => {
  it('returns unknown when eolDate is null', () => {
    const result = evaluateEol({ eolDate: null }, fixedClock('2026-01-01'));
    expect(result.status).toBe('unknown');
    expect(result.daysUntilEol).toBeNull();
  });

  it('returns unknown when eolDate is not parseable', () => {
    const result = evaluateEol({ eolDate: 'not-a-date' }, fixedClock('2026-01-01'));
    expect(result.status).toBe('unknown');
  });

  it('returns dead when eolDate is in the past', () => {
    const result = evaluateEol({ eolDate: '2020-01-01' }, fixedClock('2026-01-01'));
    expect(result.status).toBe('dead');
    expect(result.daysUntilEol).toBeLessThan(0);
  });

  it('returns critical when exactly 0 days remain', () => {
    const result = evaluateEol({ eolDate: '2026-06-01' }, fixedClock('2026-06-01'));
    expect(result.status).toBe('critical');
    expect(result.daysUntilEol).toBe(0);
  });

  it('returns critical when CRITICAL_THRESHOLD_DAYS remain', () => {
    const clock = fixedClock('2026-01-01');
    const eolDate = new Date('2026-01-01');
    eolDate.setUTCDate(eolDate.getUTCDate() + CRITICAL_THRESHOLD_DAYS);
    const result = evaluateEol({ eolDate: eolDate.toISOString().slice(0, 10) }, clock);
    expect(result.status).toBe('critical');
    expect(result.daysUntilEol).toBe(CRITICAL_THRESHOLD_DAYS);
  });

  it('returns endangered when CRITICAL_THRESHOLD_DAYS+1 remain', () => {
    const clock = fixedClock('2026-01-01');
    const eolDate = new Date('2026-01-01');
    eolDate.setUTCDate(eolDate.getUTCDate() + CRITICAL_THRESHOLD_DAYS + 1);
    const result = evaluateEol({ eolDate: eolDate.toISOString().slice(0, 10) }, clock);
    expect(result.status).toBe('endangered');
  });

  it('returns endangered when ENDANGERED_THRESHOLD_DAYS remain', () => {
    const clock = fixedClock('2026-01-01');
    const eolDate = new Date('2026-01-01');
    eolDate.setUTCDate(eolDate.getUTCDate() + ENDANGERED_THRESHOLD_DAYS);
    const result = evaluateEol({ eolDate: eolDate.toISOString().slice(0, 10) }, clock);
    expect(result.status).toBe('endangered');
  });

  it('returns alive when ENDANGERED_THRESHOLD_DAYS+1 remain', () => {
    const clock = fixedClock('2026-01-01');
    const eolDate = new Date('2026-01-01');
    eolDate.setUTCDate(eolDate.getUTCDate() + ENDANGERED_THRESHOLD_DAYS + 1);
    const result = evaluateEol({ eolDate: eolDate.toISOString().slice(0, 10) }, clock);
    expect(result.status).toBe('alive');
  });

  it('uses UTC midnight so timezone does not shift the day boundary', () => {
    const result = evaluateEol(
      { eolDate: '2027-03-15' },
      { now: () => new Date('2027-03-14T23:59:59Z') },
    );
    expect(result.daysUntilEol).toBe(1);
  });

  /**
   * NEW: noEolPlanned=true means the provider explicitly confirmed no EOL.
   * Previously eol:false from endoflife.date mapped to unknown (eolDate=null).
   * Now it sets noEolPlanned=true and evaluateEol returns alive with null days.
   * Rationale: "no EOL planned" is meaningfully different from "data absent".
   */
  it('returns alive when noEolPlanned is true (provider confirmed no EOL)', () => {
    const result = evaluateEol({ eolDate: null, noEolPlanned: true }, fixedClock('2026-01-01'));
    expect(result.status).toBe('alive');
    expect(result.daysUntilEol).toBeNull();
  });

  it('noEolPlanned overrides eolDate when both present', () => {
    // Defensive: if somehow both are set, noEolPlanned wins
    const result = evaluateEol({ eolDate: '2020-01-01', noEolPlanned: true }, fixedClock('2026-01-01'));
    expect(result.status).toBe('alive');
  });

  it('property – daysUntilEol sign is consistent with status', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -3000, max: 3000 }),
        (offsetDays) => {
          const today = new Date('2026-06-01');
          const eolDate = new Date(today);
          eolDate.setUTCDate(eolDate.getUTCDate() + offsetDays);
          const { status, daysUntilEol } = evaluateEol(
            { eolDate: eolDate.toISOString().slice(0, 10) },
            { now: () => today },
          );
          if (status === 'dead') return daysUntilEol !== null && daysUntilEol < 0;
          if (status === 'critical') return daysUntilEol !== null && daysUntilEol >= 0 && daysUntilEol <= CRITICAL_THRESHOLD_DAYS;
          if (status === 'endangered') return daysUntilEol !== null && daysUntilEol > CRITICAL_THRESHOLD_DAYS && daysUntilEol <= ENDANGERED_THRESHOLD_DAYS;
          if (status === 'alive') return daysUntilEol !== null && daysUntilEol > ENDANGERED_THRESHOLD_DAYS;
          return true;
        },
      ),
    );
  });
});

// ─── buildHookContext ────────────────────────────────────────────────────────

describe('buildHookContext', () => {
  it('returns valid JSON', () => {
    expect(() => JSON.parse(buildHookContext([]))).not.toThrow();
  });

  it('returns empty top when no dead/critical findings', () => {
    const findings = [stubFinding('nodejs', '20', 'alive'), stubFinding('python', '3.12', 'unknown')];
    const payload = JSON.parse(buildHookContext(findings));
    expect(payload.dead).toBe(0);
    expect(payload.critical).toBe(0);
    expect(payload.top).toHaveLength(0);
  });

  it('counts dead and critical separately', () => {
    const findings = [
      stubFinding('nodejs', '16', 'dead'),
      stubFinding('python', '3.6', 'dead'),
      stubFinding('ruby', '2.7', 'critical'),
    ];
    const payload = JSON.parse(buildHookContext(findings));
    expect(payload.dead).toBe(2);
    expect(payload.critical).toBe(1);
  });

  it('top entries carry product, cycle and file:line', () => {
    const findings = [stubFinding('nodejs', '16', 'dead', 'package.json', 5)];
    const payload = JSON.parse(buildHookContext(findings));
    expect(payload.top[0]).toMatchObject({ p: 'nodejs', c: '16', f: 'package.json:5' });
  });

  it('caps top at 3 entries', () => {
    const findings = Array.from({ length: 10 }, (_, i) => stubFinding(`pkg${i}`, '1', 'dead'));
    const payload = JSON.parse(buildHookContext(findings));
    expect(payload.top.length).toBeLessThanOrEqual(3);
  });

  it('result is always ≤ 512 characters', () => {
    const findings = Array.from({ length: 20 }, (_, i) =>
      stubFinding(`very-long-product-name-number-${i}`, `cycle-${i}`, 'dead', `src/file-${i}.ts`, i + 1),
    );
    expect(buildHookContext(findings).length).toBeLessThanOrEqual(512);
  });
});

// ─── generateMigrationPlan ───────────────────────────────────────────────────

describe('generateMigrationPlan', () => {
  const baseEolInfo: EolInfo = { eolDate: '2020-01-01', latestRelease: '20.11.1' };

  it('dead plan contains WHEN and SHALL', () => {
    const plan = generateMigrationPlan({ product: 'nodejs', cycle: '16', status: 'dead', eolInfo: baseEolInfo });
    expect(plan).toMatch(/WHEN/);
    expect(plan).toMatch(/SHALL/);
    expect(plan).toMatch(/2020-01-01/);
  });

  it('critical plan contains WHEN and SHALL', () => {
    const plan = generateMigrationPlan({ product: 'nodejs', cycle: '18', status: 'critical', eolInfo: { eolDate: '2026-09-01' } });
    expect(plan).toMatch(/WHEN/);
    expect(plan).toMatch(/SHALL/);
  });

  it('endangered plan contains WHERE and SHALL', () => {
    const plan = generateMigrationPlan({ product: 'python', cycle: '3.9', status: 'endangered', eolInfo: { eolDate: '2027-01-01' } });
    expect(plan).toMatch(/WHERE/);
    expect(plan).toMatch(/SHALL/);
  });

  it('alive plan contains WHERE and SHALL', () => {
    const plan = generateMigrationPlan({ product: 'go', cycle: '1.22', status: 'alive', eolInfo: { eolDate: '2028-01-01' } });
    expect(plan).toMatch(/WHERE/);
    expect(plan).toMatch(/SHALL/);
  });

  it('unknown plan contains WHERE and SHALL', () => {
    const plan = generateMigrationPlan({ product: 'ruby', cycle: '3.2', status: 'unknown', eolInfo: { eolDate: null } });
    expect(plan).toMatch(/WHERE/);
    expect(plan).toMatch(/SHALL/);
  });

  /**
   * CHANGED (owner requirement): this test used to assert that latestRelease
   * ("20.11.1") is named as the upgrade target. endoflife.date `latest` is the
   * newest patch of the declared cycle, so for a retired cycle that advice is
   * wrong. Only `successor`, a still-supported newer cycle, is ever the target.
   */
  it('names the supported successor cycle as the upgrade target', () => {
    const plan = generateMigrationPlan({
      product: 'nodejs', cycle: '16', status: 'dead',
      eolInfo: { eolDate: '2020-01-01', latestRelease: '16.20.2', successor: '22' },
    });
    expect(plan).toContain('**nodejs 22**');
  });

  it('never offers the newest patch of the retired cycle as the target', () => {
    for (const status of ['dead', 'critical', 'endangered'] as const) {
      const plan = generateMigrationPlan({
        product: 'nodejs', cycle: '16', status,
        eolInfo: { eolDate: '2020-01-01', latestRelease: '16.20.2' },
      });
      expect(plan, status).not.toContain('16.20.2');
      expect(plan, status).toContain('latest stable release of a supported cycle');
    }
  });

  it('keeps self-describing successor ids as they are', () => {
    const lambda = generateMigrationPlan({
      product: 'aws-lambda', cycle: 'nodejs18.x', status: 'endangered',
      eolInfo: { eolDate: '2027-08-31', successor: 'nodejs24.x' },
    });
    expect(lambda).toContain('**nodejs24.x**');
    expect(lambda).not.toContain('aws-lambda nodejs24.x');
  });

  it('ignores a successor equal to the declared cycle', () => {
    const plan = generateMigrationPlan({
      product: 'openai', cycle: 'gpt-4o', status: 'dead',
      eolInfo: { eolDate: '2020-01-01', successor: 'gpt-4o' },
    });
    expect(plan).not.toContain('**gpt-4o**');
  });

  it('falls back gracefully when latestRelease is absent', () => {
    const plan = generateMigrationPlan({ product: 'nodejs', cycle: '16', status: 'dead', eolInfo: { eolDate: '2020-01-01' } });
    expect(plan).toContain('latest stable release');
  });

  it('includes sourceUrl when present in eolInfo', () => {
    const plan = generateMigrationPlan({
      product: 'aws-lambda', cycle: 'nodejs18.x', status: 'dead',
      eolInfo: { eolDate: '2025-09-30', sourceUrl: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html' },
    });
    expect(plan).toContain('docs.aws.amazon.com');
  });

  // ─── Copy review regressions ───────────────────────────────────────────────

  // endoflife.date /api/ubuntu/22.04.json, recorded 2026-11-29.
  const ubuntu2204: EolInfo = {
    eolDate: '2027-06-01', supportDate: '2024-09-30', extendedSupportDate: '2032-04-21',
    successor: '26.04', sourceUrl: 'https://endoflife.date/ubuntu',
  };

  it('endangered: Ubuntu 22.04 with 183 days left must migrate before 2027-06-01, not "within 365 days"', () => {
    const plan = generateMigrationPlan({
      product: 'ubuntu', cycle: '22.04', status: 'endangered', eolInfo: ubuntu2204, daysUntilEol: 183, ecosystem: 'docker',
    });
    expect(plan).toContain('### ⚠️ `ubuntu 22.04` reaches the end of standard security maintenance on 2027-06-01 (183 days remain)');
    expect(plan).toContain('the developer SHALL complete migration to **ubuntu 26.04** before `2027-06-01`.');
    expect(plan).not.toMatch(/within (the next )?365 days/);
    expect(plan).not.toContain('quarterly');
    // The 365-day window only explains the classification.
    expect(plan).toContain('**Classified endangered:** 365 days or fewer remain before this date.');
  });

  it('endangered: the deadline is the displayed date for every product, whatever the days left', () => {
    for (const days of [1, 100, 364, 365]) {
      const plan = generateMigrationPlan({
        product: 'python', cycle: '3.11', status: 'endangered', daysUntilEol: days,
        eolInfo: { eolDate: '2027-10-31', successor: '3.14' },
      });
      expect(plan, String(days)).toContain('SHALL complete migration to **python 3.14** before `2027-10-31`.');
      expect(plan, String(days)).toContain(days === 1 ? '(1 day remains)' : `(${days} days remain)`);
    }
  });

  it('critical: completes before the date and says it is today when 0 days remain', () => {
    const plan = generateMigrationPlan({
      product: 'nodejs', cycle: '20', status: 'critical', daysUntilEol: 0, eolInfo: { eolDate: '2026-04-30', successor: '24' },
    });
    expect(plan).toContain('reaches end-of-life on 2026-04-30 (today)');
    expect(plan).toContain('SHALL complete migration to **nodejs 24** before `2026-04-30`.');
  });

  it('Ubuntu: keeps ESM apart from the standard deadline and cites the source', () => {
    const plan = generateMigrationPlan({ product: 'ubuntu', cycle: '22.04', status: 'endangered', eolInfo: ubuntu2204, daysUntilEol: 183 });
    expect(plan).toContain('Expanded Security Maintenance (ESM) through an Ubuntu Pro subscription continues until 2032-04-21.');
    expect(plan).toContain('does not move the deadline above');
    expect(plan).toContain('> Source: <https://endoflife.date/ubuntu>');
    expect(plan).not.toContain('2032-04-21`');
  });

  it('dead: Node.js 18 gets a factual warning, no CVE claim, and a test-before-deploy requirement', () => {
    const eolInfo: EolInfo = { eolDate: '2025-04-30', supportDate: '2023-10-18', successor: '26', sourceUrl: 'https://endoflife.date/nodejs' };
    const image = generateMigrationPlan({ product: 'nodejs', cycle: '18', status: 'dead', eolInfo, ecosystem: 'docker' });
    expect(image).not.toMatch(/CVE|every day/i);
    expect(image).toContain('> **Warning:** `nodejs 18` reached its end of life on 2025-04-30 according to the cited source. Its maintainers no longer publish fixes for it, security fixes included.');
    expect(image).toContain('WHEN the upgrade to **nodejs 26** is made,\nthe developer SHALL test the application on **nodejs 26** before deploying the updated image.');
    const runtime = generateMigrationPlan({ product: 'nodejs', cycle: '18', status: 'dead', eolInfo, ecosystem: 'nodejs' });
    expect(runtime).toContain('SHALL test the application on **nodejs 26** before deploying the updated build.');
    expect(runtime.startsWith('### ⚰️ `nodejs 18` is end-of-life')).toBe(true);
  });

  it('dead: AI models and Lambda runtimes are described by what their source says', () => {
    const ai = generateMigrationPlan({
      product: 'openai', cycle: 'text-davinci-003', status: 'dead', ecosystem: 'ai-model', eolInfo: { eolDate: '2024-01-04', successor: 'gpt-4o-mini' },
    });
    expect(ai).toContain("was retired on 2024-01-04 according to the provider's deprecation page.");
    expect(ai).not.toContain('security fixes');
    const lambda = generateMigrationPlan({ product: 'aws-lambda', cycle: 'nodejs16.x', status: 'dead', eolInfo: { eolDate: '2026-03-09' } });
    expect(lambda).toContain('AWS Lambda runtime policy, which blocks function updates');
  });

  it('no plan names a deadline other than the cited date or claims unpatched CVEs', () => {
    for (const status of ['dead', 'critical', 'endangered', 'alive', 'unknown'] as const) {
      const plan = generateMigrationPlan({ product: 'nodejs', cycle: '18', status, eolInfo: { eolDate: '2027-01-01' }, daysUntilEol: 30 });
      expect(plan, status).not.toMatch(/CVE|365 days\.|quarterly/);
    }
  });

  it('property – every status yields a non-empty EARS plan', () => {
    const statuses: EolStatus[] = ['dead', 'critical', 'endangered', 'alive', 'unknown'];
    fc.assert(
      fc.property(
        fc.constantFrom(...statuses),
        fc.string({ minLength: 1, maxLength: 10 }),
        fc.string({ minLength: 1, maxLength: 6 }),
        (status, product, cycle) => {
          const plan = generateMigrationPlan({
            product, cycle, status,
            eolInfo: { eolDate: status === 'unknown' ? null : '2025-01-01' },
          });
          return plan.length > 0 && plan.includes('SHALL');
        },
      ),
    );
  });
});

// ─── createEolFetcher ────────────────────────────────────────────────────────

describe('createEolFetcher', () => {
  function makeHttpStub(responses: Record<string, unknown>): HttpClient {
    return {
      get: async (url: string) => {
        const key = Object.keys(responses).find(k => url.includes(k));
        const body = key ? responses[key] : null;
        return { ok: body !== null, status: body !== null ? 200 : 404, json: async () => body };
      },
    };
  }

  it('returns EolInfo for a known product/cycle', async () => {
    const http = makeHttpStub({ 'nodejs/18.json': { eol: '2025-04-30', latest: '18.20.0', lts: true } });
    const fetch = createEolFetcher(http);
    const info = await fetch('nodejs', '18');
    expect(info?.eolDate).toBe('2025-04-30');
    expect(info?.latestRelease).toBe('18.20.0');
    expect(info?.lts).toBe(true);
  });

  it('attaches the AWS runtime policy URL for aws-lambda and the endoflife.date page otherwise', async () => {
    const http = makeHttpStub({
      'aws-lambda/nodejs18.x.json': { eol: '2025-09-30', support: '2025-09-30' },
      'nodejs/20.json': { eol: '2026-04-30' },
    });
    const fetch = createEolFetcher(http);
    const lambda = await fetch('aws-lambda', 'nodejs18.x');
    expect(lambda?.sourceUrl).toBe('https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html');
    expect(lambda?.supportDate).toBe('2025-09-30');
    const node = await fetch('nodejs', '20');
    expect(node?.sourceUrl).toBe('https://endoflife.date/nodejs');
  });

  it('keeps an extendedSupport date (Ubuntu ESM) but not a bare true flag (Node.js commercial support)', async () => {
    const http = makeHttpStub({
      'ubuntu/22.04.json': { eol: '2027-06-01', support: '2024-09-30', extendedSupport: '2032-04-21' },
      'nodejs/18.json': { eol: '2025-04-30', support: '2023-10-18', extendedSupport: true },
    });
    const fetch = createEolFetcher(http);
    const ubuntu = await fetch('ubuntu', '22.04');
    expect(ubuntu?.eolDate).toBe('2027-06-01');
    expect(ubuntu?.extendedSupportDate).toBe('2032-04-21');
    expect((await fetch('nodejs', '18'))?.extendedSupportDate).toBeUndefined();
  });

  it('returns null for a 404 (unknown product/cycle)', async () => {
    const fetch = createEolFetcher(makeHttpStub({}));
    expect(await fetch('nonexistent-product', '99')).toBeNull();
  });

  it('caches: second call does not issue a second HTTP request', async () => {
    let callCount = 0;
    const http: HttpClient = {
      get: async () => { callCount++; return { ok: true, status: 200, json: async () => ({ eol: '2025-04-30' }) }; },
    };
    const fetch = createEolFetcher(http);
    await fetch('nodejs', '18');
    await fetch('nodejs', '18');
    expect(callCount).toBe(1);
  });

  /**
   * NEW: eol:false → noEolPlanned=true, eolDate=null.
   * Old behaviour returned { eolDate: null } (indistinguishable from unknown).
   * New behaviour sets noEolPlanned so evaluateEol returns 'alive' not 'unknown'.
   */
  it('eol:false → noEolPlanned=true and eolDate=null', async () => {
    const http = makeHttpStub({ 'nodejs/22.json': { eol: false, latest: '22.0.0' } });
    const fetch = createEolFetcher(http);
    const info = await fetch('nodejs', '22');
    expect(info?.eolDate).toBeNull();
    expect(info?.noEolPlanned).toBe(true);
  });

  /**
   * NEW: eol:true → EOL occurred, exact date not recorded.
   * deadWithUnknownDate=true is set; evaluateEol returns 'dead' with null days.
   * Distinct from eol:false (alive) and from 404/null result (unknown).
   */
  it('eol:true → deadWithUnknownDate=true, eolDate=null, noEolPlanned absent', async () => {
    const http: HttpClient = {
      get: async () => ({ ok: true, status: 200, json: async () => ({ eol: true, latest: '20.0.0' }) }),
    };
    const fetch = createEolFetcher(http);
    const info = await fetch('some-product', '1');
    expect(info).not.toBeNull();
    expect(info?.eolDate).toBeNull();
    expect(info?.noEolPlanned).toBeUndefined();
    // deadWithUnknownDate is the new field that evaluator reads to return 'dead'
    expect((info as { deadWithUnknownDate?: boolean })?.deadWithUnknownDate).toBe(true);
  });

  it('returns null when response body is not an object with eol', async () => {
    const http: HttpClient = {
      get: async () => ({ ok: true, status: 200, json: async () => 'not-an-object' }),
    };
    const fetch = createEolFetcher(http);
    expect(await fetch('weird', '1')).toBeNull();
  });
});

// ─── aiModelCalendar lookups ─────────────────────────────────────────────────

describe('aiModelCalendar – lookupAiModel', () => {
  /**
   * Authoritative examples from the review brief.
   * Dates come from the sources listed in aiModelCalendar.ts; never estimated.
   */
  it('text-davinci-003 retired 2024-01-04 (OpenAI deprecations page)', () => {
    const entry = lookupAiModel('openai', 'text-davinci-003');
    expect(entry).not.toBeNull();
    expect(entry?.eolDate).toBe('2024-01-04');
    expect(entry?.sourceUrl).toContain('openai.com');
  });

  it('claude-instant-1.2 retired 2024-11-06 (Anthropic deprecations page)', () => {
    const entry = lookupAiModel('anthropic', 'claude-instant-1.2');
    expect(entry).not.toBeNull();
    expect(entry?.eolDate).toBe('2024-11-06');
    expect(entry?.sourceUrl).toContain('anthropic.com');
  });

  it('gemini-2.0-flash deprecated 2026-06-01 (Google AI Studio / Gemini docs)', () => {
    const entry = lookupAiModel('google-gemini', 'gemini-2.0-flash');
    expect(entry).not.toBeNull();
    expect(entry?.eolDate).toBe('2026-06-01');
    expect(entry?.sourceUrl).toContain('google.dev');
  });

  it('aws-lambda lookups return null — Lambda runtimes use endoflife.date HTTP, not this calendar', () => {
    // AWS Lambda runtime rows were removed from the static calendar.
    // The orchestrator routes ecosystem "aws-lambda" through eolFetcher (HTTP).
    // lookupAiModel must return null for any aws-lambda key so the orchestrator
    // falls through to the HTTP path.
    expect(lookupAiModel('aws-lambda', 'nodejs18.x')).toBeNull();
    expect(lookupAiModel('aws-lambda', 'nodejs22.x')).toBeNull();
    expect(lookupAiModel('aws-lambda', 'python3.11')).toBeNull();
  });

  it('latestRelease is a supported successor, not the retiring cycle (OpenAI)', () => {
    // text-davinci-003 retires; latestRelease must not be "text-davinci-003"
    const entryDavinci = lookupAiModel('openai', 'text-davinci-003');
    expect(entryDavinci?.latestRelease).not.toBe('text-davinci-003');
    expect(entryDavinci?.latestRelease).toBe('gpt-3.5-turbo');
  });

  it('unknown model returns null', () => {
    expect(lookupAiModel('openai', 'gpt-99-made-up')).toBeNull();
    expect(lookupAiModel('unknown-provider', 'some-model')).toBeNull();
  });

  it('every calendar entry has a non-empty sourceUrl', () => {
    // Ensure no entry was added without a source citation.
    // Uses the named ESM import — no require() needed.
    for (const [key, entry] of Object.entries(AI_MODEL_CALENDAR)) {
      expect(entry.sourceUrl, `missing sourceUrl on ${key}`).toBeTruthy();
    }
  });
});

// ─── readHookFilePath ─────────────────────────────────────────────────────────

describe('readHookFilePath', () => {
  it('reads file_path (snake_case)', () => {
    expect(readHookFilePath('{"file_path":"/src/app.ts"}')).toBe('/src/app.ts');
  });

  it('reads filePath (camelCase)', () => {
    expect(readHookFilePath('{"filePath":"/src/app.ts"}')).toBe('/src/app.ts');
  });

  it('reads path (short form)', () => {
    expect(readHookFilePath('{"path":"/src/app.ts"}')).toBe('/src/app.ts');
  });

  it('reads file (Kiro minimal form)', () => {
    expect(readHookFilePath('{"file":"/src/app.ts"}')).toBe('/src/app.ts');
  });

  it('reads from nested event wrapper', () => {
    expect(readHookFilePath('{"event":{"file_path":"/src/app.ts"}}')).toBe('/src/app.ts');
  });

  it('reads from nested payload wrapper', () => {
    expect(readHookFilePath('{"payload":{"filePath":"/src/app.ts"}}')).toBe('/src/app.ts');
  });

  it('reads from nested data wrapper', () => {
    expect(readHookFilePath('{"data":{"path":"/src/app.ts"}}')).toBe('/src/app.ts');
  });

  it('reads a bare string JSON', () => {
    expect(readHookFilePath('"/src/app.ts"')).toBe('/src/app.ts');
  });

  it('returns null for invalid JSON', () => {
    expect(readHookFilePath('not-json')).toBeNull();
  });

  it('returns null for empty string value', () => {
    expect(readHookFilePath('{"file_path":""}')).toBeNull();
  });

  it('returns null when no known path key is present', () => {
    expect(readHookFilePath('{"other":"value"}')).toBeNull();
  });

  it('returns null for a JSON array', () => {
    expect(readHookFilePath('["/src/app.ts"]')).toBeNull();
  });
});

// ─── Scanner: nodeScanner ────────────────────────────────────────────────────
// MAPPING CHANGE: product was "node" (Docker Hub name), now "nodejs" (endoflife.date slug)

describe('nodeScanner', () => {
  it('detects version from .nvmrc – product is now "nodejs" (endoflife.date slug)', async () => {
    const files = [textEntry('.nvmrc', '18.20.0\n')];
    const artifacts = await artifactsOnly(nodeScanner(files));
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]?.ecosystem).toBe('nodejs');
    // CHANGED from "node": product is now the endoflife.date slug "nodejs"
    expect(artifacts[0]?.product).toBe('nodejs');
    expect(artifacts[0]?.cycle).toBe('18');
    expect(artifacts[0]?.locations[0]?.line).toBe(1);
  });

  it('handles CRLF line endings in .nvmrc', async () => {
    // Old code split on literal '\n' in template strings, which could miss \r\n
    const bytes = enc.encode('20.11.0\r\n');
    const file: FileEntry = { path: '.nvmrc', size: bytes.length, read: async () => bytes };
    const [a] = await artifactsOnly(nodeScanner([file]));
    expect(a?.cycle).toBe('20');
  });

  it('detects version from .node-version', async () => {
    const files = [textEntry('.node-version', '20.11.0')];
    const [a] = await artifactsOnly(nodeScanner(files));
    expect(a?.cycle).toBe('20');
    expect(a?.product).toBe('nodejs');
  });

  it('skips lts/iron alias in .nvmrc', async () => {
    expect(await nodeScanner([textEntry('.nvmrc', 'lts/iron')])).toHaveLength(0);
  });

  it('keeps a minimum in engines.node as a requirement, with its line number', async () => {
    // CHANGED: ">=16.0.0" used to become nodejs cycle 16 and be marked dead. A minimum is not
    // the installed version, so it now stays a requirement and is never evaluated.
    const content = JSON.stringify({ name: 'my-app', engines: { node: '>=16.0.0' } }, null, 2);
    const lines = content.split('\n');
    const expectedLine = lines.findIndex(l => /"node"\s*:/.test(l)) + 1;
    const [a] = await nodeScanner([textEntry('package.json', content)]);
    expect(a !== undefined && isRequirement(a)).toBe(true);
    expect(a).toMatchObject({ ecosystem: 'nodejs', product: 'nodejs', constraint: '>=16.0.0' });
    expect(a?.locations[0]).toEqual({ file: 'package.json', line: expectedLine, raw: '>=16.0.0', evidence: 'requirement' });
  });

  it('looks up engines.node when the range admits one major cycle', async () => {
    const pkg = JSON.stringify({ engines: { node: '^20.0.0' } }, null, 2);
    const [a] = await artifactsOnly(nodeScanner([textEntry('package.json', pkg)]));
    expect(a?.cycle).toBe('20');
    // CHANGED: the location now says the version came from a requirement.
    expect(a?.locations[0]?.evidence).toBe('requirement');
  });

  it('ignores package.json without engines', async () => {
    expect(await nodeScanner([textEntry('package.json', '{"name":"no-engines"}')])).toHaveLength(0);
  });

  it('does not crash when engines is null in package.json', async () => {
    // Regression: engines:null caused a TypeError before the null-guard was added
    const pkg = JSON.stringify({ name: 'app', engines: null });
    await expect(nodeScanner([textEntry('package.json', pkg)])).resolves.toHaveLength(0);
  });

  it('does not crash on malformed package.json', async () => {
    await expect(nodeScanner([textEntry('package.json', 'not json')])).resolves.toHaveLength(0);
  });
});

// ─── Scanner: pythonScanner ──────────────────────────────────────────────────

describe('pythonScanner', () => {
  it('detects from .python-version', async () => {
    const [a] = await artifactsOnly(pythonScanner([textEntry('.python-version', '3.11.4\n')]));
    expect(a?.ecosystem).toBe('python');
    expect(a?.cycle).toBe('3.11');
    expect(a?.locations[0]?.line).toBe(1);
  });

  it('detects from Pipfile python_version on correct line', async () => {
    const content = '[source]\nurl = "https://pypi.org/simple"\n[requires]\npython_version = "3.10"\n';
    const [a] = await artifactsOnly(pythonScanner([textEntry('Pipfile', content)]));
    expect(a?.cycle).toBe('3.10');
    expect(a?.locations[0]?.line).toBe(4);
  });

  it('keeps a pyproject.toml requires-python minimum as a requirement', async () => {
    // CHANGED: ">=3.11" used to become python cycle 3.11. A minimum is not the installed
    // version, so it now stays a requirement, on the same line, and is never evaluated.
    const content = '[build-system]\n[project]\nrequires-python = ">=3.11"\n';
    const [a] = await pythonScanner([textEntry('pyproject.toml', content)]);
    expect(a).toMatchObject({ product: 'python', constraint: '>=3.11' });
    expect(a?.locations[0]).toMatchObject({ line: 3, evidence: 'requirement' });
  });

  it('looks up requires-python when it admits one cycle', async () => {
    const [a] = await artifactsOnly(pythonScanner([textEntry('pyproject.toml', 'requires-python = "==3.11.*"\n')]));
    expect(a?.cycle).toBe('3.11');
  });

  it('detects from runtime.txt Heroku style', async () => {
    const [a] = await artifactsOnly(pythonScanner([textEntry('runtime.txt', 'python-3.9.18\n')]));
    expect(a?.cycle).toBe('3.9');
    expect(a?.locations[0]?.line).toBe(1);
  });
});

// ─── Scanner: goScanner ──────────────────────────────────────────────────────

describe('goScanner', () => {
  it('detects go version from go.mod on correct line', async () => {
    const content = 'module example.com/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n)\n';
    const [a] = await goScanner([textEntry('go.mod', content)]);
    expect(a?.ecosystem).toBe('go');
    expect(a?.cycle).toBe('1.21');
    expect(a?.locations[0]?.line).toBe(3);
  });

  it('normalises go 1.22.3 to cycle 1.22', async () => {
    const [a] = await goScanner([textEntry('go.mod', 'module m\n\ngo 1.22.3\n')]);
    expect(a?.cycle).toBe('1.22');
  });

  it('ignores non-go.mod files', async () => {
    expect(await goScanner([textEntry('go.sum', 'some content\n')])).toHaveLength(0);
  });
});

// ─── Scanner: dockerScanner ───────────────────────────────────────────────────
// MAPPING CHANGE: image names are mapped to endoflife.date slugs where they
// differ ("node" → "nodejs", "postgres" → "postgresql"). The old "node" product
// has no endoflife.date entry, so every Node base image was reported unknown.

describe('dockerScanner', () => {
  it('detects FROM with tag – image "node" maps to endoflife.date product "nodejs"', async () => {
    const [a] = await dockerScanner([textEntry('Dockerfile', 'FROM node:18-alpine\nWORKDIR /app\n')]);
    expect(a?.ecosystem).toBe('docker');
    // CHANGED from 'node': https://endoflife.date/api/node/18.json does not exist.
    expect(a?.product).toBe('nodejs');
    expect(a?.cycle).toBe('18');
    expect(a?.locations[0]?.line).toBe(1);
  });

  it('detects multi-stage FROM with correct lines', async () => {
    const content = 'FROM node:18-alpine AS builder\nFROM ubuntu:22.04\n';
    const artifacts = await dockerScanner([textEntry('Dockerfile', content)]);
    expect(artifacts).toHaveLength(2);
    expect(artifacts[0]?.locations[0]?.line).toBe(1);
    expect(artifacts[1]?.locations[0]?.line).toBe(2);
  });

  it('skips FROM scratch', async () => {
    expect(await dockerScanner([textEntry('Dockerfile', 'FROM scratch\n')])).toHaveLength(0);
  });

  it('skips FROM with :latest tag', async () => {
    expect(await dockerScanner([textEntry('Dockerfile', 'FROM node:latest\n')])).toHaveLength(0);
  });

  it('detects image: in docker-compose.yml', async () => {
    const content = 'services:\n  api:\n    image: python:3.11-slim\n';
    const [a] = await dockerScanner([textEntry('docker-compose.yml', content)]);
    expect(a?.product).toBe('python');
    expect(a?.cycle).toBe('3.11');
    expect(a?.locations[0]?.line).toBe(3);
  });
});

// ─── QA audit regressions: FROM flags, Node tags, Compose files ───────────────

describe('dockerScanner – FROM with flags (QA audit, finding 1)', () => {
  // Same shape as docker/getting-started@2fc666a: the Node stage is on line 8,
  // after a --platform flag, and later stages build FROM a stage name.
  const tutorial = [
    '# Install the base requirements for the app.',
    '# This stage is to support development.',
    'FROM --platform=$BUILDPLATFORM python:alpine AS base',
    'WORKDIR /app',
    'COPY requirements.txt .',
    'RUN pip install -r requirements.txt',
    '',
    'FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base',
    'WORKDIR /app',
    '',
    'FROM app-base AS test',
    'FROM --platform=$BUILDPLATFORM base AS dev',
    'FROM --platform=$TARGETPLATFORM nginx:1.31.9-alpine',
    '',
  ].join('\n');

  it('reports Node.js 18 at Dockerfile:8 for FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base', async () => {
    const artifacts = await dockerScanner([textEntry('Dockerfile', tutorial)]);
    const node = artifacts.find(a => a.product === 'nodejs');
    expect(node?.cycle).toBe('18');
    expect(node?.locations[0]).toEqual({ file: 'Dockerfile', line: 8, raw: 'FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base' });
  });

  it('skips untagged images and stage names after a flag, and keeps other flagged images', async () => {
    const artifacts = await dockerScanner([textEntry('Dockerfile', tutorial)]);
    expect(artifacts.map(a => `${a.product} ${a.cycle} @ ${a.locations[0]?.line}`)).toEqual(['nodejs 18 @ 8', 'nginx 1.31 @ 13']);
  });

  it('handles lowercase from, several flags, a CRLF line ending and a registry port', async () => {
    const content = 'from --platform=linux/amd64 --some-flag=x node:20-alpine as build\r\nFROM localhost:5000/node\r\nFROM localhost:5000/ubuntu:22.04\r\n';
    const artifacts = await dockerScanner([textEntry('Dockerfile', content)]);
    expect(artifacts.map(a => `${a.product} ${a.cycle} @ ${a.locations[0]?.line}`)).toEqual(['nodejs 20 @ 1', 'ubuntu 22.04 @ 3']);
  });

  it.each([
    ['FROM --platform=$BUILDPLATFORM node:18-alpine AS app-base', 'node:18-alpine'],
    ['FROM node:18', 'node:18'],
    ['  FROM   --platform=linux/arm64   ubuntu:22.04', 'ubuntu:22.04'],
    ['FROM --platform=linux/amd64', null],
    ['FROM', null],
    ['RUN echo FROM node:18', null],
  ])('fromImage(%j) = %j', (line, expected) => {
    expect(fromImage(line)).toBe(expected);
  });
});

describe('dockerScanner – Node.js tags map to the major cycle (QA audit, finding 2)', () => {
  it.each([
    ['node:18', '18'],
    ['node:18.20', '18'],
    ['node:18.20.8-alpine', '18'],
    ['node:18-alpine3.20', '18'],
    ['docker.io/library/node:22.11.0-bookworm-slim', '22'],
  ])('FROM %s → nodejs %s', async (image, cycle) => {
    const [a] = await dockerScanner([textEntry('Dockerfile', `FROM ${image}\n`)]);
    expect(`${a?.product} ${a?.cycle}`).toBe(`nodejs ${cycle}`);
  });

  it('keeps the existing major.minor rule for other images', async () => {
    const content = 'FROM python:3.11\nFROM python:3.11.9-slim\nFROM ubuntu:22.04\nFROM golang:1.22.5\nFROM postgres:16\n';
    const artifacts = await dockerScanner([textEntry('Dockerfile', content)]);
    expect(artifacts.map(a => `${a.product} ${a.cycle}`)).toEqual(['python 3.11', 'python 3.11', 'ubuntu 22.04', 'go 1.22', 'postgresql 16']);
  });
});

describe('dockerScanner – Compose files (QA audit, finding 3)', () => {
  const compose = [
    'services:',
    '  web:',
    '    image: node:18.20.8-alpine # pinned for the demo',
    '  db:',
    '    image: "postgres:16"   # quoted',
    '  cache:',
    "    image: 'redis:7.2'",
    '  docs:',
    '    image: python:3.11-slim\t# tab before the comment',
    '  # image: ubuntu:20.04',
    '  build-only:',
    '    image:',
    '',
  ].join('\n');

  it.each(['compose.yaml', 'compose.yml', 'compose.override.yaml', 'docker-compose.yml', 'docker-compose.prod.yaml', 'deploy/compose.yaml'])(
    'reads image declarations in %s',
    async path => {
      const artifacts = await dockerScanner([textEntry(path, compose)]);
      expect(artifacts.map(a => `${a.product} ${a.cycle} @ ${a.locations[0]?.file}:${a.locations[0]?.line}`)).toEqual([
        `nodejs 18 @ ${path}:3`,
        `postgresql 16 @ ${path}:5`,
        `redis 7.2 @ ${path}:7`,
        `python 3.11 @ ${path}:9`,
      ]);
    },
  );

  it.each(['composer.yaml', 'my-compose.yml', 'compose.json', 'compose.yaml.bak'])('ignores %s', async path => {
    expect(await dockerScanner([textEntry(path, compose)])).toHaveLength(0);
  });

  it.each([
    ['    image: node:18 # comment', 'node:18'],
    ['    image: "node:18" # comment', 'node:18'],
    ["    image: 'node:18'", 'node:18'],
    // YAML needs whitespace after the colon of a key; this is one plain scalar.
    ['    image:"node:18"', null],
    ['    image: node:18\r', 'node:18'],
    ['    image: "node:18"x', null],
    ['    image: "node:18', null],
    ['    image: # nothing', null],
    ['    image: two words', null],
    ['    image: ""', null],
    ['    image: app#v2', 'app#v2'],
  ])('composeImage(%j) = %j', (line, expected) => {
    expect(composeImage(line)).toBe(expected);
  });
});

// ─── Scanner: actionsScanner ──────────────────────────────────────────────────

describe('actionsScanner', () => {
  it('detects runs-on ubuntu label', async () => {
    const content = 'jobs:\n  test:\n    runs-on: ubuntu-22.04\n';
    const [a] = await actionsScanner([textEntry('.github/workflows/ci.yml', content)]);
    expect(a?.ecosystem).toBe('github-actions');
    expect(a?.product).toBe('ubuntu');
    expect(a?.cycle).toBe('22.04');
    expect(a?.locations[0]?.line).toBe(3);
  });

  it('detects uses: action pin', async () => {
    const content = 'steps:\n  - uses: actions/checkout@v3\n';
    const artifacts = await actionsScanner([textEntry('.github/workflows/ci.yml', content)]);
    const action = artifacts.find(a => a.product === 'actions/checkout');
    expect(action?.cycle).toBe('3');
    expect(action?.locations[0]?.line).toBe(2);
  });

  it('ignores files outside .github/workflows/', async () => {
    expect(await actionsScanner([textEntry('ci.yml', 'runs-on: ubuntu-22.04\n')])).toHaveLength(0);
  });

  it('ignores ubuntu-latest (no fixed EOL)', async () => {
    const artifacts = await actionsScanner([textEntry('.github/workflows/ci.yml', '    runs-on: ubuntu-latest\n')]);
    expect(artifacts.filter(a => a.product === 'ubuntu')).toHaveLength(0);
  });
});

// ─── Scanner: lambdaScanner ───────────────────────────────────────────────────
// MAPPING CHANGE: product was language name (e.g. "node"), now "aws-lambda".
// Cycle was language version (e.g. "18"), now raw runtime ID ("nodejs18.x").
// Rationale: AWS Lambda support windows differ from language EOL windows;
// they are tracked separately via the AI model calendar.

describe('lambdaScanner', () => {
  it('SAM template.yaml – product="aws-lambda", cycle=raw runtime ID', async () => {
    const content = 'Resources:\n  Fn:\n    Type: AWS::Serverless::Function\n    Properties:\n      Runtime: nodejs18.x\n';
    const [a] = await lambdaScanner([textEntry('template.yaml', content)]);
    expect(a?.ecosystem).toBe('aws-lambda');
    // CHANGED: was product="node", cycle="18"; now product="aws-lambda", cycle="nodejs18.x"
    expect(a?.product).toBe('aws-lambda');
    expect(a?.cycle).toBe('nodejs18.x');
    expect(a?.locations[0]?.line).toBe(5);
  });

  it('serverless.yml – product="aws-lambda", cycle=raw runtime ID', async () => {
    const content = 'provider:\n  name: aws\n  runtime: python3.11\n';
    const [a] = await lambdaScanner([textEntry('serverless.yml', content)]);
    // CHANGED: was product="python", cycle="3.11"
    expect(a?.product).toBe('aws-lambda');
    expect(a?.cycle).toBe('python3.11');
  });

  it('Terraform .tf – product="aws-lambda", cycle=raw runtime ID', async () => {
    const content = 'resource "aws_lambda_function" "api" {\n  runtime = "nodejs20.x"\n}\n';
    const [a] = await lambdaScanner([textEntry('main.tf', content)]);
    // CHANGED: was product="node", cycle="20"
    expect(a?.product).toBe('aws-lambda');
    expect(a?.cycle).toBe('nodejs20.x');
    expect(a?.locations[0]?.line).toBe(2);
  });

  it('CDK Runtime.NODEJS_18_X – product="aws-lambda", cycle="nodejs18.x"', async () => {
    const content = 'const fn = new lambda.Function(this, \'Fn\', {\n  runtime: lambda.Runtime.NODEJS_18_X,\n});\n';
    const [a] = await lambdaScanner([textEntry('lib/stack.ts', content)]);
    // CHANGED: was product="node", cycle="18"
    expect(a?.product).toBe('aws-lambda');
    expect(a?.cycle).toBe('nodejs18.x');
  });

  it('provided.al2 – product="aws-lambda", cycle="provided.al2"', async () => {
    const content = '      Runtime: provided.al2\n';
    const [a] = await lambdaScanner([textEntry('template.yaml', content)]);
    // CHANGED: was product="amazon-linux", cycle="2"
    expect(a?.product).toBe('aws-lambda');
    expect(a?.cycle).toBe('provided.al2');
  });

  it('calendar has no aws-lambda entries — provided.al2 EOL is served by endoflife.date HTTP', () => {
    // Cross-check: the static calendar must not contain aws-lambda entries.
    // provided.al2 EOL is served live via GET /api/aws-lambda/provided.al2.json
    expect(lookupAiModel('aws-lambda', 'provided.al2')).toBeNull();
  });
});

// ─── Scanner: aiModelScanner ─────────────────────────────────────────────────

describe('aiModelScanner', () => {
  it('detects OpenAI text-davinci-003 in a TypeScript file', async () => {
    const content = 'const model = "text-davinci-003";\n';
    const [a] = await aiModelScanner([textEntry('src/client.ts', content)]);
    expect(a?.ecosystem).toBe('ai-model');
    expect(a?.product).toBe('openai');
    expect(a?.cycle).toBe('text-davinci-003');
    expect(a?.locations[0]?.line).toBe(1);
  });

  it('detects Anthropic claude-instant-1.2', async () => {
    const content = 'model = "claude-instant-1.2"\n';
    const artifacts = await aiModelScanner([textEntry('app.py', content)]);
    const a = artifacts.find(x => x.cycle === 'claude-instant-1.2');
    expect(a?.product).toBe('anthropic');
  });

  it('detects Google gemini-2.0-flash', async () => {
    const content = 'const model = "gemini-2.0-flash";\n';
    const artifacts = await aiModelScanner([textEntry('src/ai.ts', content)]);
    const a = artifacts.find(x => x.cycle === 'gemini-2.0-flash');
    expect(a?.product).toBe('google-gemini');
  });

  it('detects Amazon Bedrock cross-vendor model ID', async () => {
    const content = 'const modelId = "anthropic.claude-3-sonnet-20240229-v1:0";\n';
    const artifacts = await aiModelScanner([textEntry('src/bedrock.ts', content)]);
    const a = artifacts.find(x => x.product === 'amazon-bedrock');
    expect(a?.cycle).toContain('anthropic.claude');
  });

  it('ignores files with non-scannable extensions', async () => {
    const content = '"text-davinci-003"\n';
    expect(await aiModelScanner([textEntry('data.bin', content)])).toHaveLength(0);
    expect(await aiModelScanner([textEntry('image.png', content)])).toHaveLength(0);
  });

  it('reports correct line number for model on line 3', async () => {
    const content = '// config\nconst x = 1;\nconst model = "text-davinci-003";\n';
    const artifacts = await aiModelScanner([textEntry('src/cfg.ts', content)]);
    const a = artifacts.find(x => x.cycle === 'text-davinci-003');
    expect(a?.locations[0]?.line).toBe(3);
  });
});

// ─── evaluateEol – deadWithUnknownDate ───────────────────────────────────────

describe('evaluateEol – deadWithUnknownDate', () => {
  /**
   * eol:true from endoflife.date → deadWithUnknownDate=true in EolInfo.
   * evaluateEol must return status 'dead' even though eolDate is null.
   * This path is distinct from noEolPlanned (alive) and from plain null (unknown).
   */
  it('returns dead with null daysUntilEol when deadWithUnknownDate is true', () => {
    const result = evaluateEol(
      { eolDate: null, deadWithUnknownDate: true },
      fixedClock('2026-01-01'),
    );
    expect(result.status).toBe('dead');
    expect(result.daysUntilEol).toBeNull();
  });

  it('deadWithUnknownDate takes priority over null eolDate (which would be unknown)', () => {
    // Without the flag, null eolDate → unknown
    const withoutFlag = evaluateEol({ eolDate: null }, fixedClock('2026-01-01'));
    expect(withoutFlag.status).toBe('unknown');
    // With the flag, same eolDate → dead
    const withFlag = evaluateEol({ eolDate: null, deadWithUnknownDate: true }, fixedClock('2026-01-01'));
    expect(withFlag.status).toBe('dead');
  });

  it('noEolPlanned still takes priority over deadWithUnknownDate (defensive)', () => {
    // If somehow both flags are set, the alive signal wins (no EOL planned = still supported)
    const result = evaluateEol(
      { eolDate: null, noEolPlanned: true, deadWithUnknownDate: true },
      fixedClock('2026-01-01'),
    );
    expect(result.status).toBe('alive');
  });
});

// ─── Scanner: rubyScanner ────────────────────────────────────────────────────

describe('rubyScanner', () => {
  it('detects from .ruby-version', async () => {
    const files = [textEntry('.ruby-version', '3.2.4\n')];
    const [a] = await rubyScanner(files);
    expect(a?.ecosystem).toBe('ruby');
    expect(a?.product).toBe('ruby');
    expect(a?.cycle).toBe('3.2');
    expect(a?.locations[0]?.line).toBe(1);
    expect(a?.locations[0]?.file).toBe('.ruby-version');
  });

  it('normalises patch version 3.1.4 to cycle 3.1', async () => {
    const [a] = await rubyScanner([textEntry('.ruby-version', '3.1.4')]);
    expect(a?.cycle).toBe('3.1');
  });

  it('detects ruby directive in Gemfile with exact version', async () => {
    const content = "source 'https://rubygems.org'\nruby '3.2.4'\ngem 'rails'\n";
    const [a] = await rubyScanner([textEntry('Gemfile', content)]);
    expect(a?.ecosystem).toBe('ruby');
    expect(a?.cycle).toBe('3.2');
    // "ruby '3.2.4'" is line 2
    expect(a?.locations[0]?.line).toBe(2);
    expect(a?.locations[0]?.file).toBe('Gemfile');
  });

  it('detects ruby directive in Gemfile with pessimistic constraint', async () => {
    // ruby "~> 3.1" — tilde strips to cycle 3.1
    const content = 'ruby "~> 3.1"\n';
    const [a] = await rubyScanner([textEntry('Gemfile', content)]);
    expect(a?.cycle).toBe('3.1');
  });

  it('ignores files that are not .ruby-version or Gemfile', async () => {
    const content = "ruby '3.2.4'\n";
    // A random .rb file should not be scanned for the ruby version directive
    expect(await rubyScanner([textEntry('config/application.rb', content)])).toHaveLength(0);
  });

  it('ignores .ruby-version with empty content', async () => {
    expect(await rubyScanner([textEntry('.ruby-version', '\n')])).toHaveLength(0);
    expect(await rubyScanner([textEntry('.ruby-version', '')])).toHaveLength(0);
  });

  it('detects multiple ruby entries in a Gemfile with correct line numbers', async () => {
    // Unusual but valid: two ruby calls (e.g. in conditional blocks)
    const content = "ruby '3.1.0'\n# comment\nruby '3.2.0'\n";
    const artifacts = await rubyScanner([textEntry('Gemfile', content)]);
    expect(artifacts.length).toBeGreaterThanOrEqual(2);
    expect(artifacts[0]?.locations[0]?.line).toBe(1);
    expect(artifacts[1]?.locations[0]?.line).toBe(3);
  });
});

// ─── Scanner: dotnetScanner ───────────────────────────────────────────────────
// CYCLE CHANGE: .NET 5+ cycles were "8.0"/"7.0"; they are now "8"/"7". Measured on
// 2026-11-29, https://endoflife.date/api/dotnet/8.0.json answers 404 and
// /api/dotnet/8.json answers 200, so the old cycles always resolved to unknown.
// .NET Core keeps major.minor ("3.1"), which endoflife.date also uses.

describe('dotnetScanner', () => {
  it('maps a platform-specific TFM (net8.0-windows) to cycle "8"', async () => {
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFramework>net8.0-windows</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const [a] = await dotnetScanner([textEntry('Desktop.csproj', content)]);
    expect(a?.cycle).toBe('8');
    expect(a?.locations[0]?.line).toBe(3);
  });

  it('dotnetCycle follows endoflife.date naming for every version shape', () => {
    expect(dotnetCycle('8.0')).toBe('8');
    expect(dotnetCycle('8.0.100')).toBe('8');
    expect(dotnetCycle('10.0.1')).toBe('10');
    expect(dotnetCycle('8')).toBe('8');
    expect(dotnetCycle('3.1')).toBe('3.1');
    expect(dotnetCycle('2.1.818')).toBe('2.1');
    expect(dotnetCycle('4')).toBeNull();
    expect(dotnetCycle('latest')).toBeNull();
  });

  it('maps Microsoft .NET container images to the same cycle naming', async () => {
    const content = 'FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build\nFROM mcr.microsoft.com/dotnet/aspnet:8\n';
    const artifacts = await dockerScanner([textEntry('Dockerfile', content)]);
    expect(artifacts.map(a => `${a.product} ${a.cycle}`)).toEqual(['dotnet 8', 'dotnet 8']);
  });

  it('maps golang, postgres and mongo images to their endoflife.date slugs', async () => {
    const content = 'FROM golang:1.22-alpine\nFROM postgres:16\nFROM mongo:7.0\nFROM redis:7.2\n';
    const artifacts = await dockerScanner([textEntry('Dockerfile', content)]);
    expect(artifacts.map(a => `${a.product} ${a.cycle}`)).toEqual(['go 1.22', 'postgresql 16', 'mongodb 7.0', 'redis 7.2']);
  });

  it('keeps major.minor for .NET Core SDKs in global.json', async () => {
    const [a] = await dotnetScanner([textEntry('global.json', '{"sdk":{"version":"3.1.426"}}')]);
    expect(a?.cycle).toBe('3.1');
  });

  it('detects TargetFramework from .csproj', async () => {
    const content = '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const [a] = await dotnetScanner([textEntry('MyApp.csproj', content)]);
    expect(a?.ecosystem).toBe('dotnet');
    expect(a?.product).toBe('dotnet');
    expect(a?.cycle).toBe('8');
    // "<TargetFramework>net8.0</TargetFramework>" is line 3
    expect(a?.locations[0]?.line).toBe(3);
    expect(a?.locations[0]?.file).toBe('MyApp.csproj');
  });

  it('detects TargetFrameworks (plural) and emits one artifact per TFM', async () => {
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFrameworks>net8.0;net7.0</TargetFrameworks>\n  </PropertyGroup>\n</Project>\n';
    const artifacts = await dotnetScanner([textEntry('MyLib.csproj', content)]);
    expect(artifacts).toHaveLength(2);
    expect(artifacts.map(a => a.cycle).sort()).toEqual(['7', '8']);
    // Both on line 3
    expect(artifacts[0]?.locations[0]?.line).toBe(3);
    expect(artifacts[1]?.locations[0]?.line).toBe(3);
  });

  it('maps netcoreapp3.1 to product "dotnet" cycle "3.1"', async () => {
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFramework>netcoreapp3.1</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const [a] = await dotnetScanner([textEntry('App.csproj', content)]);
    expect(a?.product).toBe('dotnet');
    expect(a?.cycle).toBe('3.1');
  });

  it('maps netstandard2.1 to product "dotnet-standard"', async () => {
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFramework>netstandard2.1</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const [a] = await dotnetScanner([textEntry('MyLib.csproj', content)]);
    expect(a?.product).toBe('dotnet-standard');
    expect(a?.cycle).toBe('2.1');
  });

  it('detects sdk version from global.json with correct line number', async () => {
    const content = '{\n  "sdk": {\n    "version": "8.0.100",\n    "rollForward": "latestFeature"\n  }\n}\n';
    const lines = content.split('\n');
    const expectedLine = lines.findIndex(l => l.includes('"version"')) + 1;
    const [a] = await dotnetScanner([textEntry('global.json', content)]);
    expect(a?.ecosystem).toBe('dotnet');
    expect(a?.product).toBe('dotnet');
    expect(a?.cycle).toBe('8');
    expect(a?.locations[0]?.line).toBe(expectedLine);
  });

  it('detects TargetFramework in Directory.Build.props', async () => {
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const [a] = await dotnetScanner([textEntry('Directory.Build.props', content)]);
    expect(a?.cycle).toBe('8');
    expect(a?.locations[0]?.file).toBe('Directory.Build.props');
  });

  it('ignores global.json without sdk.version', async () => {
    const content = '{"msbuild-sdks":{"Microsoft.Build.Traversal":"3.0.44"}}\n';
    expect(await dotnetScanner([textEntry('global.json', content)])).toHaveLength(0);
  });

  it('ignores malformed global.json', async () => {
    expect(await dotnetScanner([textEntry('global.json', 'not json')])).toHaveLength(0);
  });

  it('ignores .ts or .js files (only scans .csproj, global.json, Directory.Build.props)', async () => {
    const content = '<TargetFramework>net8.0</TargetFramework>\n';
    expect(await dotnetScanner([textEntry('src/index.ts', content)])).toHaveLength(0);
  });
});
