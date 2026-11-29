/**
 * AWS Lambda runtime scanner.
 * Detects runtimes from:
 *   - SAM template.yaml (AWS::Serverless::Function Runtime)
 *   - Serverless Framework serverless.yml (provider.runtime / function.runtime)
 *   - AWS CDK TypeScript (Runtime.NODEJS_20_X string patterns)
 *   - Terraform aws_lambda_function.runtime attribute
 *
 * Product: "aws-lambda"
 * Cycle:   the raw AWS runtime identifier, e.g. "nodejs20.x", "python3.11", "java17".
 *
 * Rationale: Lambda runtime support windows are set by AWS independently of the
 * upstream language EOL calendar. The AWS Lambda deprecation schedule lives at
 * https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html
 * and is tracked in the AI model calendar under product "aws-lambda".
 * Keeping the cycle as the full runtime ID lets the provider calendar map it
 * directly without ambiguity with language-level artifacts.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact } from '../models.js';

const DECODER = new TextDecoder();

/** Returns true if the string is a recognised AWS Lambda runtime identifier. */
function isKnownRuntime(rt: string): boolean {
  return (
    /^nodejs\d+\.x$/.test(rt) ||
    /^python\d+\.\d+$/.test(rt) ||
    /^java\d+$/.test(rt) ||
    /^ruby\d+\.\d+$/.test(rt) ||
    /^dotnet\d+$/.test(rt) ||
    /^provided\.al2(023)?$/.test(rt) ||
    /^go\d+\.\d+\.x$/.test(rt)
  );
}

/** Converts a CDK Runtime enum member name to a raw runtime string. */
function cdkIdentifierToRuntime(identifier: string): string | null {
  // NODEJS_20_X → nodejs20.x
  const node = identifier.match(/^NODEJS_(\d+)_X$/);
  if (node?.[1]) return `nodejs${node[1]}.x`;

  // PYTHON_3_11 → python3.11
  const python = identifier.match(/^PYTHON_(\d+)_(\d+)$/);
  if (python?.[1] && python?.[2]) return `python${python[1]}.${python[2]}`;

  // JAVA_17 → java17
  const java = identifier.match(/^JAVA_(\d+)$/);
  if (java?.[1]) return `java${java[1]}`;

  // RUBY_3_2 → ruby3.2
  const ruby = identifier.match(/^RUBY_(\d+)_(\d+)$/);
  if (ruby?.[1] && ruby?.[2]) return `ruby${ruby[1]}.${ruby[2]}`;

  // DOTNET_8 → dotnet8
  const dotnet = identifier.match(/^DOTNET_(\d+)$/);
  if (dotnet?.[1]) return `dotnet${dotnet[1]}`;

  // PROVIDED_AL2 → provided.al2
  if (identifier === 'PROVIDED_AL2') return 'provided.al2';
  if (identifier === 'PROVIDED_AL2023') return 'provided.al2023';

  return null;
}

function makeArtifact(runtime: string, file: string, line: number, rawLine: string): Artifact {
  return {
    ecosystem: 'aws-lambda',
    product: 'aws-lambda',
    cycle: runtime,
    locations: [{ file, line, raw: rawLine }],
  };
}

export async function lambdaScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';
    const text = DECODER.decode(await file.read());
    const lines = text.split(/\r?\n/);

    // SAM template.yaml / template.yml
    if (name === 'template.yaml' || name === 'template.yml') {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const match = line.match(/^\s*Runtime:\s*["']?(\S+?)["']?\s*$/i);
        if (match?.[1] && isKnownRuntime(match[1])) {
          artifacts.push(makeArtifact(match[1], file.path, i + 1, line.trim()));
        }
      }
      continue;
    }

    // Serverless Framework serverless.yml / serverless.yaml
    if (name === 'serverless.yml' || name === 'serverless.yaml') {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const match = line.match(/^\s*runtime:\s*["']?(\S+?)["']?\s*$/);
        if (match?.[1] && isKnownRuntime(match[1])) {
          artifacts.push(makeArtifact(match[1], file.path, i + 1, line.trim()));
        }
      }
      continue;
    }

    // Terraform *.tf files
    if (name.endsWith('.tf')) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // runtime = "nodejs20.x"
        const match = line.match(/^\s*runtime\s*=\s*["'](\S+?)["']/);
        if (match?.[1] && isKnownRuntime(match[1])) {
          artifacts.push(makeArtifact(match[1], file.path, i + 1, line.trim()));
        }
      }
      continue;
    }

    // CDK TypeScript files (exclude test files)
    if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.spec.ts')) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // Match: lambda.Runtime.NODEJS_20_X or Runtime.NODEJS_20_X
        const globalMatch = line.match(/(?:lambda\.)?Runtime\.([A-Z0-9_]+)/g);
        if (globalMatch) {
          for (const m of globalMatch) {
            const identifier = m.split('.').pop() ?? '';
            const runtime = cdkIdentifierToRuntime(identifier);
            if (runtime && isKnownRuntime(runtime)) {
              artifacts.push(makeArtifact(runtime, file.path, i + 1, line.trim()));
            }
          }
        }
      }
    }
  }

  return artifacts;
}
