/**
 * Obituario – Scanner Contract Tests
 *
 * Every scanner must satisfy these shape invariants when given a minimal
 * fixture file for its ecosystem:
 *
 *   1. Returns at least one Artifact.
 *   2. Each Artifact has a non-empty product string.
 *   3. Each Artifact has a non-empty cycle string; each Requirement a non-empty constraint.
 *   4. Each Artifact has at least one Location.
 *   5. Each Location has path === the fixture file path.
 *   6. Each Location has a line number ≥ 1.
 *   7. Each Location has a non-empty raw string.
 *   8. The ecosystem field matches the expected ecosystem for that scanner.
 *
 * These tests use inline file fixtures — no disk reads, no network calls.
 * "Recorded sample dates" are only used here as content inside fixture strings
 * (e.g. a Dockerfile FROM line), not as expected EOL dates.
 */

import { describe, it, expect } from 'vitest';

import { nodeScanner }    from '../../src/core/scanners/nodeScanner.js';
import { pythonScanner }  from '../../src/core/scanners/pythonScanner.js';
import { goScanner }      from '../../src/core/scanners/goScanner.js';
import { rubyScanner }    from '../../src/core/scanners/rubyScanner.js';
import { dotnetScanner }  from '../../src/core/scanners/dotnetScanner.js';
import { dockerScanner }  from '../../src/core/scanners/dockerScanner.js';
import { actionsScanner } from '../../src/core/scanners/actionsScanner.js';
import { lambdaScanner }  from '../../src/core/scanners/lambdaScanner.js';
import { aiModelScanner } from '../../src/core/scanners/aiModelScanner.js';

import type { Artifact, Ecosystem, Requirement } from '../../src/core/models.js';
import { isRequirement } from '../../src/core/versionConstraint.js';
import type { FileEntry } from '../../src/core/ports.js';

// ─── helpers ────────────────────────────────────────────────────────────────

const enc = new TextEncoder();

function entry(path: string, content: string): FileEntry {
  const bytes = enc.encode(content);
  return { path, size: bytes.length, read: async () => bytes };
}

/**
 * Asserts all shape invariants for every artifact returned by a scanner.
 * @param artifacts  The raw output of the scanner under test.
 * @param ecosystem  Expected ecosystem discriminant for every artifact.
 * @param fixturePath  The single file path passed to the scanner.
 */
function assertContract(
  artifacts: Array<Artifact | Requirement>,
  ecosystem: Ecosystem,
  fixturePath: string,
): void {
  expect(artifacts.length, 'scanner must return at least one artifact').toBeGreaterThan(0);

  for (const artifact of artifacts) {
    // Shape: ecosystem
    expect(artifact.ecosystem, 'ecosystem must match').toBe(ecosystem);

    // Shape: product
    expect(typeof artifact.product, 'product must be a string').toBe('string');
    expect(artifact.product.length, 'product must be non-empty').toBeGreaterThan(0);

    // Shape: cycle, or for a requirement (a range, never evaluated) its constraint.
    // CHANGED: scanners may now return requirements, which have no cycle.
    const version = isRequirement(artifact) ? artifact.constraint : artifact.cycle;
    expect(typeof version, 'cycle or constraint must be a string').toBe('string');
    expect(version.length, 'cycle or constraint must be non-empty').toBeGreaterThan(0);

    // Shape: locations
    expect(artifact.locations.length, 'must have at least one location').toBeGreaterThan(0);

    for (const loc of artifact.locations) {
      // Location: file path matches fixture
      expect(loc.file, 'location file must match fixture path').toBe(fixturePath);

      // Location: 1-based line number
      expect(loc.line, 'location line must be ≥ 1').toBeGreaterThanOrEqual(1);

      // Location: raw snippet non-empty
      expect(typeof loc.raw, 'raw must be a string').toBe('string');
      expect(loc.raw.length, 'raw must be non-empty').toBeGreaterThan(0);
    }
  }
}

// ─── nodejs ──────────────────────────────────────────────────────────────────

describe('contract: nodeScanner', () => {
  it('satisfies shape invariants from .nvmrc', async () => {
    const path = '.nvmrc';
    const artifacts = await nodeScanner([entry(path, '20.11.0\n')]);
    assertContract(artifacts, 'nodejs', path);
    expect(artifacts[0]?.product).toBe('nodejs');
    expect(artifacts[0]).toMatchObject({ cycle: '20' });
  });

  it('satisfies shape invariants from package.json engines.node', async () => {
    const path = 'package.json';
    const content = JSON.stringify({ name: 'app', engines: { node: '>=18.0.0' } }, null, 2);
    const artifacts = await nodeScanner([entry(path, content)]);
    assertContract(artifacts, 'nodejs', path);
    expect(artifacts[0]?.product).toBe('nodejs');
    // CHANGED from cycle '18': a minimum is a requirement, never an installed version.
    expect(artifacts[0]).toMatchObject({ constraint: '>=18.0.0' });
  });
});

// ─── python ──────────────────────────────────────────────────────────────────

describe('contract: pythonScanner', () => {
  it('satisfies shape invariants from .python-version', async () => {
    const path = '.python-version';
    const artifacts = await pythonScanner([entry(path, '3.11.4\n')]);
    assertContract(artifacts, 'python', path);
    expect(artifacts[0]?.product).toBe('python');
    expect(artifacts[0]).toMatchObject({ cycle: '3.11' });
  });

  it('satisfies shape invariants from pyproject.toml', async () => {
    const path = 'pyproject.toml';
    const content = '[project]\nrequires-python = ">=3.12"\n';
    const artifacts = await pythonScanner([entry(path, content)]);
    assertContract(artifacts, 'python', path);
    // CHANGED from cycle '3.12': a minimum is a requirement, never an installed version.
    expect(artifacts[0]).toMatchObject({ constraint: '>=3.12' });
  });
});

// ─── go ──────────────────────────────────────────────────────────────────────

describe('contract: goScanner', () => {
  it('satisfies shape invariants from go.mod', async () => {
    const path = 'go.mod';
    const content = 'module example.com/app\n\ngo 1.22\n';
    const artifacts = await goScanner([entry(path, content)]);
    assertContract(artifacts, 'go', path);
    expect(artifacts[0]?.product).toBe('go');
    expect(artifacts[0]?.cycle).toBe('1.22');
  });
});

// ─── ruby ────────────────────────────────────────────────────────────────────

describe('contract: rubyScanner', () => {
  it('satisfies shape invariants from .ruby-version', async () => {
    const path = '.ruby-version';
    const artifacts = await rubyScanner([entry(path, '3.2.2\n')]);
    assertContract(artifacts, 'ruby', path);
    expect(artifacts[0]?.product).toBe('ruby');
    expect(artifacts[0]?.cycle).toBe('3.2');
  });

  it('satisfies shape invariants from Gemfile ruby directive', async () => {
    const path = 'Gemfile';
    const content = "source 'https://rubygems.org'\nruby '3.1.4'\n";
    const artifacts = await rubyScanner([entry(path, content)]);
    assertContract(artifacts, 'ruby', path);
    expect(artifacts[0]?.cycle).toBe('3.1');
  });
});

// ─── dotnet ──────────────────────────────────────────────────────────────────

describe('contract: dotnetScanner', () => {
  it('satisfies shape invariants from .csproj TargetFramework', async () => {
    const path = 'App.csproj';
    const content = '<Project>\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n  </PropertyGroup>\n</Project>\n';
    const artifacts = await dotnetScanner([entry(path, content)]);
    assertContract(artifacts, 'dotnet', path);
    expect(artifacts[0]?.product).toBe('dotnet');
    // CHANGED from '8.0': endoflife.date names .NET 5+ cycles by major version.
    expect(artifacts[0]?.cycle).toBe('8');
  });

  it('satisfies shape invariants from global.json sdk.version', async () => {
    const path = 'global.json';
    const content = '{\n  "sdk": {\n    "version": "8.0.100"\n  }\n}\n';
    const artifacts = await dotnetScanner([entry(path, content)]);
    assertContract(artifacts, 'dotnet', path);
    // CHANGED from '8.0': endoflife.date names .NET 5+ cycles by major version.
    expect(artifacts[0]?.cycle).toBe('8');
  });
});

// ─── docker ──────────────────────────────────────────────────────────────────

describe('contract: dockerScanner', () => {
  it('satisfies shape invariants from Dockerfile FROM line', async () => {
    const path = 'Dockerfile';
    // ubuntu:22.04 — a versioned tag with a known EOL calendar entry
    const content = 'FROM ubuntu:22.04\nWORKDIR /app\n';
    const artifacts = await dockerScanner([entry(path, content)]);
    assertContract(artifacts, 'docker', path);
    expect(artifacts[0]?.product).toBe('ubuntu');
    expect(artifacts[0]?.cycle).toBe('22.04');
    expect(artifacts[0]?.locations[0]?.line).toBe(1);
  });

  it('satisfies shape invariants from docker-compose.yml image field', async () => {
    const path = 'docker-compose.yml';
    const content = 'services:\n  db:\n    image: postgres:16\n';
    const artifacts = await dockerScanner([entry(path, content)]);
    assertContract(artifacts, 'docker', path);
    // CHANGED from 'postgres': the endoflife.date slug is "postgresql".
    expect(artifacts[0]?.product).toBe('postgresql');
    expect(artifacts[0]?.cycle).toBe('16');
    expect(artifacts[0]?.locations[0]?.line).toBe(3);
  });
});

// ─── github-actions ───────────────────────────────────────────────────────────

describe('contract: actionsScanner', () => {
  it('satisfies shape invariants from runs-on label', async () => {
    const path = '.github/workflows/ci.yml';
    const content = 'jobs:\n  test:\n    runs-on: ubuntu-22.04\n';
    const artifacts = await actionsScanner([entry(path, content)]);
    assertContract(artifacts, 'github-actions', path);
    expect(artifacts[0]?.product).toBe('ubuntu');
    expect(artifacts[0]?.cycle).toBe('22.04');
    expect(artifacts[0]?.locations[0]?.line).toBe(3);
  });

  it('satisfies shape invariants from uses: action pin', async () => {
    const path = '.github/workflows/ci.yml';
    const content = 'steps:\n  - uses: actions/checkout@v4\n';
    const artifacts = await actionsScanner([entry(path, content)]);
    assertContract(artifacts, 'github-actions', path);
    const checkout = artifacts.find(a => a.product === 'actions/checkout');
    expect(checkout).toBeDefined();
    expect(checkout?.cycle).toBe('4');
    expect(checkout?.locations[0]?.line).toBe(2);
  });
});

// ─── aws-lambda ───────────────────────────────────────────────────────────────

describe('contract: lambdaScanner', () => {
  it('satisfies shape invariants from SAM template.yaml', async () => {
    const path = 'template.yaml';
    // nodejs20.x — a versioned Lambda runtime; eolDate served by endoflife.date
    const content = [
      'AWSTemplateFormatVersion: "2010-09-09"',
      'Transform: AWS::Serverless-2016-10-31',
      'Resources:',
      '  Fn:',
      '    Type: AWS::Serverless::Function',
      '    Properties:',
      '      Runtime: nodejs20.x',
      '      Handler: index.handler',
    ].join('\n') + '\n';
    const artifacts = await lambdaScanner([entry(path, content)]);
    assertContract(artifacts, 'aws-lambda', path);
    expect(artifacts[0]?.product).toBe('aws-lambda');
    // Cycle is the raw runtime ID, not just the version number
    expect(artifacts[0]?.cycle).toBe('nodejs20.x');
    expect(artifacts[0]?.locations[0]?.line).toBe(7);
  });

  it('satisfies shape invariants from Terraform .tf runtime attribute', async () => {
    const path = 'lambda.tf';
    const content = 'resource "aws_lambda_function" "fn" {\n  runtime = "python3.12"\n}\n';
    const artifacts = await lambdaScanner([entry(path, content)]);
    assertContract(artifacts, 'aws-lambda', path);
    expect(artifacts[0]?.product).toBe('aws-lambda');
    expect(artifacts[0]?.cycle).toBe('python3.12');
    expect(artifacts[0]?.locations[0]?.line).toBe(2);
  });

  it('satisfies shape invariants from Serverless Framework serverless.yml', async () => {
    const path = 'serverless.yml';
    const content = 'provider:\n  name: aws\n  runtime: nodejs22.x\n';
    const artifacts = await lambdaScanner([entry(path, content)]);
    assertContract(artifacts, 'aws-lambda', path);
    expect(artifacts[0]?.cycle).toBe('nodejs22.x');
  });

  it('satisfies shape invariants from CDK Runtime.PYTHON_3_12', async () => {
    const path = 'lib/stack.ts';
    const content = 'const fn = new lambda.Function(this, "F", {\n  runtime: lambda.Runtime.PYTHON_3_12,\n});\n';
    const artifacts = await lambdaScanner([entry(path, content)]);
    assertContract(artifacts, 'aws-lambda', path);
    expect(artifacts[0]?.cycle).toBe('python3.12');
  });
});

// ─── ai-model ─────────────────────────────────────────────────────────────────

describe('contract: aiModelScanner', () => {
  it('satisfies shape invariants for an OpenAI model ID in TypeScript', async () => {
    const path = 'src/llm.ts';
    // text-davinci-003 retired 2024-01-04 per OpenAI deprecations page
    const content = 'const model = "text-davinci-003";\nexport { model };\n';
    const artifacts = await aiModelScanner([entry(path, content)]);
    assertContract(artifacts, 'ai-model', path);
    expect(artifacts[0]?.product).toBe('openai');
    expect(artifacts[0]?.cycle).toBe('text-davinci-003');
    expect(artifacts[0]?.locations[0]?.line).toBe(1);
  });

  it('satisfies shape invariants for an Anthropic model ID in Python', async () => {
    const path = 'app/client.py';
    // claude-instant-1.2 retired 2024-11-06 per Anthropic deprecations page
    const content = 'MODEL = "claude-instant-1.2"\n';
    const artifacts = await aiModelScanner([entry(path, content)]);
    assertContract(artifacts, 'ai-model', path);
    expect(artifacts[0]?.product).toBe('anthropic');
    expect(artifacts[0]?.cycle).toBe('claude-instant-1.2');
  });

  it('satisfies shape invariants for a Gemini model ID in TypeScript', async () => {
    const path = 'src/gemini.ts';
    // gemini-2.0-flash deprecated 2026-06-01 per Google AI docs
    const content = 'const model = "gemini-2.0-flash";\n';
    const artifacts = await aiModelScanner([entry(path, content)]);
    assertContract(artifacts, 'ai-model', path);
    expect(artifacts[0]?.product).toBe('google-gemini');
    expect(artifacts[0]?.cycle).toBe('gemini-2.0-flash');
  });
});
