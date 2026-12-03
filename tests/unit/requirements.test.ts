/**
 * Obituario – version requirements, PHP, runtime version files and the README fallback.
 *
 * The rule under test: a minimum or a range ("&gt;=8.0", "5.7+") is never turned
 * into an installed version and never evaluated. Only evidence that admits a
 * single release cycle reaches the lifecycle lookup.
 *
 * Controlled fixtures only: inline strings and tests/fixtures/php-project.
 */

import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { NodeFileReader } from '../../src/adapters/NodeFileReader.js';
import { ZipFileReader } from '../../src/adapters/ZipFileReader.js';
import { jsonKeyLine } from '../../src/core/jsonLines.js';
import { mergeRequirements } from '../../src/core/merger.js';
import type { Artifact, Requirement, ScanResult } from '../../src/core/models.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { Clock, FileEntry, HttpClient } from '../../src/core/ports.js';
import { scanVerdict, unconfirmedCount } from '../../src/core/report.js';
import { scanTargetFilter } from '../../src/core/scanTargets.js';
import { nodeScanner } from '../../src/core/scanners/nodeScanner.js';
import { phpScanner } from '../../src/core/scanners/phpScanner.js';
import { pythonScanner } from '../../src/core/scanners/pythonScanner.js';
import { readmeScanner } from '../../src/core/scanners/readmeScanner.js';
import { toolVersionsScanner } from '../../src/core/scanners/toolVersionsScanner.js';
import { renderText } from '../../src/core/textReport.js';
import {
  constraintKey,
  fromVersionFile,
  isRequirement,
  normaliseConstraint,
  singleCycle,
} from '../../src/core/versionConstraint.js';
import { makeZipball } from '../helpers/zip.js';

const enc = new TextEncoder();
const entry = (path: string, text: string): FileEntry => {
  const bytes = enc.encode(text);
  return { path, size: bytes.length, read: async () => bytes };
};
const clock: Clock = { now: () => new Date('2026-12-03T12:00:00Z') };

/** endoflife.date answers recorded for the cycles these fixtures can reach; 404 otherwise. */
const RECORDED: Readonly<Record<string, unknown>> = {
  'https://endoflife.date/api/php/8.1.json': { eol: '2025-12-31', support: '2023-11-25', latest: '8.1.33' },
  'https://endoflife.date/api/php/8.2.json': { eol: '2026-12-31', support: '2024-12-31', latest: '8.2.29' },
  'https://endoflife.date/api/nodejs/18.json': { eol: '2025-04-30', support: '2023-10-18', latest: '18.20.8' },
};
/** Every lifecycle URL requested, so a test can prove a range was never looked up. */
function recordingHttp(): HttpClient & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    async get(url: string) {
      urls.push(url);
      const body = RECORDED[url];
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body ?? {} };
    },
  };
}

const where = (x: Artifact | Requirement | undefined) => x?.locations.map(l => `${l.file}:${l.line}:${l.evidence ?? 'version'}`);

// ─── singleCycle ─────────────────────────────────────────────────────────────

describe('singleCycle', () => {
  it.each([
    // [constraint, scheme, expected]
    ['8.1', 'major.minor', '8.1'],
    ['8.1.2', 'major.minor', '8.1'],
    ['v8.1.2', 'major.minor', '8.1'],
    ['8.1.*', 'major.minor', '8.1'],
    ['8.1.x-dev', 'major.minor', '8.1'],
    ['~8.1.0', 'major.minor', '8.1'],
    ['~=3.11.2', 'major.minor', '3.11'],
    ['==3.11.*', 'major.minor', '3.11'],
    ['>=8.1 <8.2', 'major.minor', '8.1'],
    ['>=8.1, <8.2', 'major.minor', '8.1'],
    ['>= 8.1 < 8.2', 'major.minor', '8.1'],
    ['>=8.1.3 <=8.1.9', 'major.minor', '8.1'],
    ['8.1.* || 8.1.5', 'major.minor', '8.1'],
    ['20', 'major', '20'],
    ['20.x', 'major', '20'],
    ['^20.11', 'major', '20'],
    ['~20.1', 'major', '20'],
    ['>=18 <19', 'major', '18'],
  ])('%s (%s) admits only cycle %s', (constraint, scheme, expected) => {
    expect(singleCycle(constraint, scheme as 'major' | 'major.minor')).toBe(expected);
  });

  it.each([
    ['>=8.0', 'major.minor'],
    ['>8.0', 'major.minor'],
    ['<8.2', 'major.minor'],
    ['^8.1', 'major.minor'],
    ['~8.1', 'major.minor'],
    ['~=3.11', 'major.minor'],
    ['8', 'major.minor'],
    ['8.x', 'major.minor'],
    ['^7.4 || ^8.0', 'major.minor'],
    ['7.4 | 8.0', 'major.minor'],
    ['8.0 - 8.3', 'major.minor'],
    ['>=8.1 <8.3', 'major.minor'],
    ['>=8.2 <8.1', 'major.minor'],
    ['!=8.0', 'major.minor'],
    ['*', 'major.minor'],
    ['lts/iron', 'major'],
    ['>=18', 'major'],
    ['18 || 20', 'major'],
    ['', 'major'],
  ])('%s (%s) admits no single cycle', (constraint, scheme) => {
    expect(singleCycle(constraint, scheme as 'major' | 'major.minor')).toBeNull();
  });
});

describe('constraint spelling', () => {
  it('normalises "5.7+", "≥ 5.7" and ">= 5.7" to ">=5.7"', () => {
    expect(normaliseConstraint('5.7+')).toBe('>=5.7');
    expect(normaliseConstraint('≥ 5.7')).toBe('>=5.7');
    expect(normaliseConstraint(' >=  5.7 ')).toBe('>=5.7');
    expect(normaliseConstraint('^7.4  ||  ^8.0')).toBe('^7.4 || ^8.0');
  });

  it('treats ">=8", ">=8.0" and ">=8.0.0" as one requirement, but not "~8.1" and "~8.1.0"', () => {
    expect(constraintKey('>=8.0.0')).toBe(constraintKey('>=8'));
    expect(constraintKey('>=8.0')).toBe(constraintKey('>=8'));
    expect(constraintKey('>=8.10')).not.toBe(constraintKey('>=8.1'));
    expect(constraintKey('~8.1')).not.toBe(constraintKey('~8.1.0'));
  });

  it('skips version-file aliases that name no release', () => {
    const at = { file: 'f', line: 1, raw: '' };
    for (const alias of ['lts/iron', 'system', 'latest', 'node', 'ref:main', 'pypy3.10-7.3.12']) {
      expect(fromVersionFile('php', 'php', alias, at)).toBeNull();
    }
    // Too coarse for one PHP cycle: kept, as a requirement, never evaluated.
    expect(fromVersionFile('php', 'php', '8', at)).toMatchObject({ constraint: '8' });
  });
});

describe('jsonKeyLine', () => {
  const text = '{\n  "require": {\n    "php": ">=8.0"\n  },\n  "config": {\n    "platform": {\n      "php": "8.1.2"\n    }\n  },\n  "list": [{"php": "x"}]\n}\n';
  it('tells nested keys with the same name apart', () => {
    expect(jsonKeyLine(text, ['require', 'php'])).toBe(3);
    expect(jsonKeyLine(text, ['config', 'platform', 'php'])).toBe(7);
  });
  it('returns null for a missing path, and ignores keys inside arrays', () => {
    expect(jsonKeyLine(text, ['php'])).toBeNull();
    expect(jsonKeyLine(text, ['list', 'php'])).toBeNull();
    expect(jsonKeyLine('{"a\\"b": {"c": 1}}', ['a"b', 'c'])).toBe(1);
  });
});

// ─── PHP: composer.json and .php-version ─────────────────────────────────────

describe('phpScanner', () => {
  it('labels require.php as a requirement and config.platform.php as a Composer platform target', async () => {
    const composer = '{\n  "require": {\n    "php": ">=8.0"\n  },\n  "config": {\n    "platform": {\n      "php": "8.1.2"\n    }\n  }\n}\n';
    const [requirement, platform] = await phpScanner([entry('composer.json', composer)]);
    expect(requirement).toEqual({
      ecosystem: 'php', product: 'php', constraint: '>=8.0',
      locations: [{ file: 'composer.json', line: 3, raw: '"php": ">=8.0"', evidence: 'requirement' }],
    });
    expect(platform).toEqual({
      ecosystem: 'php', product: 'php', cycle: '8.1',
      locations: [{ file: 'composer.json', line: 7, raw: '"php": "8.1.2"', evidence: 'platform' }],
    });
  });

  it('looks up require.php only when it pins one cycle', async () => {
    const [pinned] = await phpScanner([entry('composer.json', '{"require":{"php":"~8.2.0"}}')]);
    expect(pinned).toMatchObject({ cycle: '8.2' });
    const [caret] = await phpScanner([entry('composer.json', '{"require":{"php":"^8.2"}}')]);
    expect(caret).toMatchObject({ constraint: '^8.2' });
  });

  it('reads nested composer.json files and ignores broken or unrelated ones', async () => {
    const found = await phpScanner([
      entry('apps/api/composer.json', '{"require":{"php":"^8.1"}}'),
      entry('composer.json', 'not json'),
      entry('other/composer.json', '{"require":{"ext-json":"*"},"config":{"platform":{"php":""}}}'),
      entry('composer.lock', '{"platform":{"php":"8.1"}}'),
    ]);
    expect(found).toEqual([
      { ecosystem: 'php', product: 'php', constraint: '^8.1', locations: [{ file: 'apps/api/composer.json', line: 1, raw: '{"require":{"php":"^8.1"}}', evidence: 'requirement' }] },
    ]);
  });

  it('reads .php-version as a declared version', async () => {
    const [a] = await phpScanner([entry('.php-version', '8.3.14\n')]);
    expect(a).toEqual({ ecosystem: 'php', product: 'php', cycle: '8.3', locations: [{ file: '.php-version', line: 1, raw: '8.3.14' }] });
    expect(await phpScanner([entry('.php-version', 'system\n')])).toEqual([]);
    expect(await phpScanner([entry('.php-version', '\n')])).toEqual([]);
  });
});

// ─── Runtime version files ───────────────────────────────────────────────────

describe('toolVersionsScanner', () => {
  it('reads nodejs, node, python and php, with the first version of each line', async () => {
    const text = '# pinned by asdf\nnodejs 20.11.1\npython 3.12.1 3.11.7 # fallback\nphp 8.2.15\nruby 3.3.0\nnode 22.1.0\n';
    const found = await toolVersionsScanner([entry('.tool-versions', text)]);
    expect(found.map(f => [f.ecosystem, isRequirement(f) ? f.constraint : f.cycle, where(f)?.[0]])).toEqual([
      ['nodejs', '20', '.tool-versions:2:version'],
      ['python', '3.12', '.tool-versions:3:version'],
      ['php', '8.2', '.tool-versions:4:version'],
      ['nodejs', '22', '.tool-versions:6:version'],
    ]);
  });

  it('skips non-release values and other files', async () => {
    const text = 'nodejs lts\npython system\nphp latest\nnodejs ref:v1.0.2\npython\n';
    expect(await toolVersionsScanner([entry('.tool-versions', text), entry('tool-versions.txt', 'nodejs 18')])).toEqual([]);
  });
});

describe('version files beside the new formats', () => {
  it('.python-version: the first entry wins; comments, "system" and non-CPython names are skipped', async () => {
    const [a] = await pythonScanner([entry('.python-version', '# pyenv\n3.12.4\n3.11.9\n')]);
    expect(a).toMatchObject({ cycle: '3.12', locations: [{ line: 2, raw: '3.12.4' }] });
    expect(await pythonScanner([entry('.python-version', 'system\n')])).toEqual([]);
    expect(await pythonScanner([entry('.python-version', 'pypy3.10-7.3.12\n')])).toEqual([]);
  });

  it('.nvmrc with an alias such as "node" or "lts/*" names no release', async () => {
    expect(await nodeScanner([entry('.nvmrc', 'node\n')])).toEqual([]);
    expect(await nodeScanner([entry('.nvmrc', 'lts/*\n')])).toEqual([]);
  });

  it('package.json volta.node is a declared version; engines.node keeps its range', async () => {
    const pkg = JSON.stringify({ engines: { node: '>=18' }, volta: { node: '20.11.1' } }, null, 2);
    const found = await nodeScanner([entry('package.json', pkg)]);
    expect(found).toEqual([
      { ecosystem: 'nodejs', product: 'nodejs', constraint: '>=18', locations: [{ file: 'package.json', line: 3, raw: '>=18', evidence: 'requirement' }] },
      { ecosystem: 'nodejs', product: 'nodejs', cycle: '20', locations: [{ file: 'package.json', line: 6, raw: '20.11.1' }] },
    ]);
  });
});

// ─── README fallback ─────────────────────────────────────────────────────────

describe('readmeScanner', () => {
  it('reads labelled Spanish requirements and keeps minimums as requirements', async () => {
    const readme = [
      '# Sistema de citas',
      'Desarrollado con **PHP 8** y **MySQL**.',
      '',
      '## Requisitos e instalación',
      '1. **Versión de PHP**: PHP 8.0 o superior (extensiones `pdo_mysql`, `mbstring`).',
      '2. **Base de datos**: MySQL 5.7+ / MariaDB 10.2+.',
      '',
      '### Pasos',
      '1. Importa el esquema en MySQL 8.0.',
    ].join('\n');
    const found = await readmeScanner([entry('README.md', readme)]);
    expect(found).toEqual([
      { ecosystem: 'php', product: 'php', constraint: '>=8.0', locations: [{ file: 'README.md', line: 5, raw: readme.split('\n')[4], evidence: 'documented' }] },
      { ecosystem: 'database', product: 'mysql', constraint: '>=5.7', locations: [{ file: 'README.md', line: 6, raw: readme.split('\n')[5], evidence: 'documented' }] },
      { ecosystem: 'database', product: 'mariadb', constraint: '>=10.2', locations: [{ file: 'README.md', line: 6, raw: readme.split('\n')[5], evidence: 'documented' }] },
    ]);
  });

  it('reads labelled English requirements: headings, tables, inline labels and label lines', async () => {
    const readme = [
      'Requires PHP >= 8.1.',
      '',
      'Requirements',
      '============',
      '',
      '| Component | Version |',
      '|-----------|---------|',
      '| PHP | 8.2 |',
      '| MariaDB | 10.6 or later |',
      '',
      '## Usage',
      'Runs on PHP 7.4 too.',
      '',
      '**Prerequisites:**',
      '- MySQL 8.0 to 8.4',
      '- PHP 7.4 or 8.0',
      '',
      'MySQL 5.5 is mentioned after the list, unlabelled.',
    ].join('\n');
    const found = await readmeScanner([entry('README.md', readme)]);
    expect(found.map(f => [f.product, isRequirement(f) ? f.constraint : `cycle ${f.cycle}`, f.locations[0]?.line])).toEqual([
      ['php', '>=8.1', 1],
      ['php', 'cycle 8.2', 8],
      ['mariadb', '>=10.6', 9],
      ['mysql', '8.0 - 8.4', 15],
      ['php', '7.4 || 8.0', 16],
    ]);
    expect(found.every(f => f.locations.every(l => l.evidence === 'documented'))).toBe(true);
  });

  it.each([
    // [README line, product, constraint kept]
    ['Minimum PHP 8.0', 'php', '>=8.0'],
    ['Versión mínima: PHP 8.0', 'php', '>=8.0'],
    ['- PHP minimum version: 8.0', 'php', '>=8.0'],
    ['Requiere al menos PHP 8.1 y MySQL 5.7', 'php', '>=8.1'],
    ['Requiere al menos PHP 8.1 y MySQL 5.7', 'mysql', '>=5.7'],
    ['Requires PHP >=8.0 <8.3', 'php', '>=8.0 <8.3'],
    ['Requires PHP >= 8.0, < 8.3.', 'php', '>=8.0 <8.3'],
    ['Requires PHP 7.4 or 8.0+', 'php', '7.4 || >=8.0'],
    ['Requisitos: PHP 7.4 o 8.0 o superior', 'php', '7.4 || >=8.0'],
    ['Requires MySQL ≤ 8.0', 'mysql', '<=8.0'],
  ])('keeps the whole meaning of %j for %s: %s, never looked up', async (line, product, constraint) => {
    const http = recordingHttp();
    const result = await scanRepo({ fileReader: { list: async () => [entry('README.md', `${line}\n`)] }, httpClient: http, clock });
    expect(result.findings).toEqual([]);
    expect(http.urls).toEqual([]);
    const requirement = result.requirements.find(r => r.product === product);
    expect(requirement).toMatchObject({ constraint, locations: [{ file: 'README.md', line: 1, raw: line, evidence: 'documented' }] });
    expect(requirement?.asWritten).toBeUndefined();
  });

  it.each([
    // [README line, product, wording kept as written]
    ['Requires PHP 8.0+, 8.2 recommended', 'php', '8.0+, 8.2 recommended'],
    ['Requisitos: PHP 8.1 (recomendado 8.3)', 'php', '8.1 (recomendado 8.3)'],
    ['Requires PHP 8.0 or lower', 'php', '8.0 or lower'],
    ['Requires PHP 8.0+ but not 8.1', 'php', '8.0+ but not 8.1'],
    ['Requires PHP 8.2 (64-bit)', 'php', '8.2 (64-bit)'],
    ['Minimum PHP 7.4 or 8.0', 'php', '7.4 or 8.0'],
    ['Requires MariaDB 10.6 tested up to 11.4', 'mariadb', '10.6 tested up to 11.4'],
  ])('keeps uncertain wording %j as written for %s, with its evidence, never evaluated', async (line, product, written) => {
    const http = recordingHttp();
    const result = await scanRepo({ fileReader: { list: async () => [entry('README.md', `${line}\n`)] }, httpClient: http, clock });
    expect(result.findings).toEqual([]);
    expect(http.urls).toEqual([]);
    expect(result.requirements.find(r => r.product === product)).toEqual({
      ecosystem: product === 'php' ? 'php' : 'database',
      product,
      constraint: written,
      asWritten: true,
      locations: [{ file: 'README.md', line: 1, raw: line, evidence: 'documented' }],
    });
    expect(renderText(result, 'fixture')).toContain('(as written, not interpreted)');
  });

  it('still reads plain wording without guessing: "PHP 8.0 or MySQL 5.7" names two products', async () => {
    const [php, mysql] = await readmeScanner([entry('README.md', 'Requires PHP 8.0 or MySQL 5.7.\n')]);
    expect(php).toMatchObject({ product: 'php', cycle: '8.0' });
    expect(mysql).toMatchObject({ product: 'mysql', cycle: '5.7' });
  });

  it('ignores passing mentions, fenced code, other products and look-alike words', async () => {
    const readme = [
      'Built with PHP 8 and MySQL 5.7.',
      '## Requirements',
      '```',
      'php: 7.0 required',
      '```',
      '- Apache 2.4',
      '- pdo_mysql 8.0, mysqli 8.0, phpunit 9.6',
      '- PostgreSQL 15',
    ].join('\n');
    expect(await readmeScanner([entry('README.md', readme)])).toEqual([]);
  });

  it('reads only the root README and those beside a nested composer.json', async () => {
    const text = '## Requirements\n- PHP 8.1 or later\n';
    const found = await readmeScanner([
      entry('README.md', text),
      entry('apps/admin/composer.json', '{}'),
      entry('apps/admin/readme.markdown', text),
      entry('assets/lib/README.md', text),
      entry('docs/requirements.md', text),
    ]);
    expect(found.flatMap(f => f.locations.map(l => l.file))).toEqual(['README.md', 'apps/admin/readme.markdown']);
  });
});

// ─── Merging, verdicts and reports ───────────────────────────────────────────

describe('equivalent evidence', () => {
  it('merges the same requirement however it is spelled, keeping every location once', () => {
    const at = (file: string, line: number, evidence: 'requirement' | 'documented') => ({ file, line, raw: '', evidence });
    const merged = mergeRequirements([
      { ecosystem: 'php', product: 'php', constraint: '>=8.0', locations: [at('composer.json', 3, 'requirement')] },
      { ecosystem: 'php', product: 'php', constraint: '>=8', locations: [at('README.md', 7, 'documented')] },
      { ecosystem: 'php', product: 'php', constraint: '>=8.0.0', locations: [at('README.md', 7, 'documented')] },
      { ecosystem: 'php', product: 'php', constraint: '^8.0', locations: [at('README.md', 9, 'documented')] },
      { ecosystem: 'database', product: 'mysql', constraint: '>=8.0', locations: [at('README.md', 8, 'documented')] },
    ]);
    expect(merged.map(r => [r.product, r.constraint, r.locations.map(l => `${l.file}:${l.line}`)])).toEqual([
      ['php', '>=8.0', ['composer.json:3', 'README.md:7']],
      ['php', '^8.0', ['README.md:9']],
      ['mysql', '>=8.0', ['README.md:8']],
    ]);
  });
});

describe('scanVerdict', () => {
  const finding = (status: 'dead' | 'critical' | 'endangered' | 'alive' | 'unknown') =>
    ({ status }) as unknown as ScanResult['findings'][number];
  const requirement: Requirement = { ecosystem: 'php', product: 'php', constraint: '>=8.0', locations: [] };
  it('tells the outcomes of a completed scan apart', () => {
    expect(scanVerdict({ findings: [], requirements: [] })).toBe('nothing-found');
    expect(scanVerdict({ findings: [], requirements: [requirement] })).toBe('requirements-only');
    expect(scanVerdict({ findings: [finding('alive')], requirements: [] })).toBe('no-end-of-support');
    for (const status of ['dead', 'critical', 'endangered'] as const) {
      expect(scanVerdict({ findings: [finding('alive'), finding(status)], requirements: [] })).toBe('end-of-support');
    }
  });

  it('never treats Unknown as supported: all Unknown is unconfirmed, a mix discloses the unknowns', () => {
    const allUnknown = { findings: [finding('unknown'), finding('unknown')], requirements: [requirement] };
    expect(scanVerdict(allUnknown)).toBe('support-unconfirmed');
    expect(unconfirmedCount(allUnknown)).toBe(2);
    // Mixed: a confirmed end-of-support warning is kept; the unknowns are counted for disclosure.
    const mixedDue = { findings: [finding('dead'), finding('unknown'), finding('alive')], requirements: [] };
    expect(scanVerdict(mixedDue)).toBe('end-of-support');
    expect(unconfirmedCount(mixedDue)).toBe(1);
    const mixedClear = { findings: [finding('alive'), finding('unknown')], requirements: [] };
    expect(scanVerdict(mixedClear)).toBe('no-end-of-support');
    expect(unconfirmedCount(mixedClear)).toBe(1);
  });
});

// ─── End to end: local folder, ZIP and the README filter ─────────────────────

const PHP_PROJECT = fileURLToPath(new URL('../fixtures/php-project', import.meta.url));

/** The fixture's expected scan, the same whichever reader supplies the files. */
function expectPhpProject(result: ScanResult, http: { urls: string[] }) {
  const findings = new Map(result.findings.map(f => [`${f.artifact.product}:${f.artifact.cycle}`, f]));
  // Composer's platform target and .tool-versions agree on PHP 8.1: one notice, both locations.
  expect(where(findings.get('php:8.1')?.artifact)).toEqual(['composer.json:9:platform', '.tool-versions:3:version']);
  expect(findings.get('php:8.1')?.status).toBe('dead');
  expect(where(findings.get('nodejs:18')?.artifact)).toEqual(['.tool-versions:2:version']);
  expect(result.findings).toHaveLength(2);

  // Sorted by product, then constraint. composer.json and README.md state the same PHP minimum: one entry.
  expect(result.requirements.map(r => [r.product, r.constraint, where(r)])).toEqual([
    ['mariadb', '>=10.2', ['README.md:8:documented']],
    ['mariadb', '>=10.6', ['admin/README.md:6:documented']],
    ['mysql', '>=5.7', ['README.md:8:documented']],
    ['php', '7.4 || 8.0', ['admin/README.md:5:documented']],
    ['php', '>=8.0', ['composer.json:4:requirement', 'README.md:7:documented']],
    ['php', '^7.4 || ^8.0', ['admin/composer.json:3:requirement']],
  ]);
  // Ranges are never looked up; nothing from vendor/ or lib/README.md is reported.
  expect(http.urls.filter(u => /\/(mysql|mariadb)\//.test(u) || /php\/(8\.0|7\.4|5\.3)\.json/.test(u))).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/lib\/README|vendor\//);
  expect(scanVerdict(result)).toBe('end-of-support');
}

describe('scanRepo over a PHP project', () => {
  it('local folder (NodeFileReader), including the nested admin/ project', async () => {
    const http = recordingHttp();
    const result = await scanRepo({ fileReader: new NodeFileReader(PHP_PROJECT), httpClient: http, clock });
    expectPhpProject(result, http);
  });

  it('ZIP import, GitHub-style wrapper removed, gives the same result', async () => {
    const files: Record<string, string> = {};
    for (const file of await new NodeFileReader(PHP_PROJECT).list()) {
      files[file.path] = new TextDecoder().decode(await file.read());
    }
    const http = recordingHttp();
    const reader = new ZipFileReader(makeZipball(files), undefined, { wrapper: 'github' });
    const result = await scanRepo({ fileReader: reader, httpClient: http, clock });
    expectPhpProject(result, http);
  });

  it('reports documented requirements alone as requirements-only, never as out of support', async () => {
    const http = recordingHttp();
    const result = await scanRepo({
      fileReader: { list: async () => [entry('README.md', '## Requisitos\n- PHP 5.6 o superior\n- MySQL 5.1+\n')] },
      httpClient: http,
      clock,
    });
    expect(result.findings).toEqual([]);
    expect(result.summary.byStatus).toEqual({ dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 });
    expect(result.requirements.map(r => `${r.product} ${r.constraint}`)).toEqual(['mysql >=5.1', 'php >=5.6']);
    expect(http.urls).toEqual([]);
    expect(scanVerdict(result)).toBe('requirements-only');
    expect(JSON.parse(result.hookContext)).toEqual({ dead: 0, critical: 0, top: [] });
  });

  it('looks up a README requirement that names exactly one cycle, labelled as documented', async () => {
    const http = recordingHttp();
    const result = await scanRepo({
      fileReader: { list: async () => [entry('README.md', '## Requirements\n- PHP 8.2\n')] },
      httpClient: http,
      clock,
    });
    expect(result.findings.map(f => [f.artifact.cycle, f.status, where(f.artifact)])).toEqual([
      ['8.2', 'critical', ['README.md:2:documented']],
    ]);
  });
});

describe('scanTargetFilter', () => {
  it('adds the root README and nested project READMEs to the path-only rules', () => {
    const paths = ['README.md', 'api/composer.json', 'api/README.md', 'web/README.md', 'docs/readme.txt', 'composer.json', '.php-version', '.tool-versions', 'logo.png'];
    const isTarget = scanTargetFilter(paths);
    expect(paths.filter(isTarget)).toEqual(['README.md', 'api/composer.json', 'api/README.md', 'composer.json', '.php-version', '.tool-versions']);
  });
});

describe('text report', () => {
  it('lists requirements with their evidence and says when they are all there is', async () => {
    const result = await scanRepo({
      fileReader: { list: async () => [entry('composer.json', '{\n  "require": {\n    "php": ">=8.0"\n  }\n}\n')] },
      httpClient: recordingHttp(),
      clock,
    });
    const text = renderText(result, 'fixture');
    expect(text).toContain('REQUIRES   php >=8.0');
    expect(text).toContain('composer.json:3 (version requirement)');
    expect(text).toContain('Only requirements were found: no installed version to check.');
    expect(text).not.toContain('No declarations found.');
  });

  it('labels platform targets on findings, and says when nothing is near its end of life', async () => {
    const http: HttpClient = {
      get: async url => ({
        ok: url.endsWith('/php/8.4.json'),
        status: url.endsWith('/php/8.4.json') ? 200 : 404,
        json: async () => ({ eol: '2028-12-31' }),
      }),
    };
    const result = await scanRepo({
      fileReader: { list: async () => [entry('composer.json', '{"config":{"platform":{"php":"8.4.1"}}}')] },
      httpClient: http,
      clock,
    });
    const text = renderText(result, 'fixture');
    expect(text).toContain('composer.json:1 (Composer platform target)');
    expect(text).toContain('No version checked is past or within a year of its end of life.');
    expect(text).not.toContain('could not be confirmed');
  });

  it('says support could not be confirmed when every finding is unknown, and discloses unknowns in a mix', async () => {
    const http = recordingHttp();
    const blind = await scanRepo({ fileReader: { list: async () => [entry('.php-version', '8.9.0\n')] }, httpClient: http, clock });
    const blindText = renderText(blind, 'fixture');
    expect(scanVerdict(blind)).toBe('support-unconfirmed');
    expect(blindText).toContain('Support status could not be confirmed: no lifecycle data was found for any version checked.');
    expect(blindText).not.toContain('No version');

    const mixed = await scanRepo({
      fileReader: { list: async () => [entry('.php-version', '8.1.2\n'), entry('.tool-versions', 'php 8.9.0\nnodejs 99.0.0\n')] },
      httpClient: recordingHttp(),
      clock,
    });
    const mixedText = renderText(mixed, 'fixture');
    expect(mixed.findings.map(f => `${f.artifact.cycle} ${f.status}`).sort()).toEqual(['8.1 dead', '8.9 unknown', '99 unknown']);
    expect(mixedText).toMatch(/^DEAD\s+php 8\.1/m);
    expect(mixedText).toContain('Support status could not be confirmed for 2 versions: no lifecycle data was found.');
  });
});
