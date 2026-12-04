/**
 * Obituario – MCP tools: scan_repo, check_eol, check_text.
 *
 * All three are read-only. They reuse the same core as the CLI and the web app,
 * so dates come only from endoflife.date and the provider calendar, and missing
 * data is reported as unknown. Failures become tool results with isError: true
 * and a fixed message; raw exception text, URLs and file contents are never echoed.
 */

import type { FetchLike } from '../adapters/githubHttp.js';
import { NODE_FS, openTarget, TargetError, type TargetFs } from '../adapters/openTarget.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../core/archiveLimits.js';
import { normaliseArchivePath } from '../core/archivePath.js';
import { createEolFetcher } from '../core/eolFetcher.js';
import { InvalidGitHubUrlError } from '../core/githubUrl.js';
import { lookupLifecycle } from '../core/lifecycle.js';
import type { Finding, ScanResult } from '../core/models.js';
import { scanRepo } from '../core/orchestrator.js';
import type { Clock, FileReader, HttpClient } from '../core/ports.js';
import { sortFindings } from '../core/report.js';
import { isScanTarget } from '../core/scanTargets.js';
import { describeFinding, renderText } from '../core/textReport.js';

export interface ToolDeps {
  http: HttpClient;
  clock: Clock;
  fs?: TargetFs;
  /** fetch used for GitHub zipball downloads. */
  fetch?: FetchLike;
}

export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };

export const MAX_TEXT_CHARS = DEFAULT_ARCHIVE_LIMITS.maxFileBytes;
const PRODUCT_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._+/-]{0,99}$';
const CYCLE_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._+:@/-]{0,149}$';

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: 'scan_repo',
    title: 'Scan a repository for end-of-life dependencies',
    description:
      'Scans a local directory, a local .zip archive, or a public GitHub repository URL for runtime, ' +
      'container base image, GitHub Actions, AWS Lambda and AI model declarations. Returns each one with ' +
      'its end-of-life status (dead, critical, endangered, alive, unknown), countdown, exact file:line, ' +
      'cited source and an EARS migration plan. Dates come only from endoflife.date and official provider calendars.',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          minLength: 1,
          maxLength: 2048,
          description: 'A directory path, a path to a .zip file, or https://github.com/<owner>/<repo>[/tree/<ref>].',
        },
      },
      required: ['target'],
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
  },
  {
    name: 'check_eol',
    title: 'Check the end of life of one product cycle',
    description:
      'Looks up one product cycle and returns its status, end-of-life and support dates, a still-supported ' +
      'successor cycle, the cited source and an EARS migration plan. Use endoflife.date product slugs ' +
      '(nodejs, python, go, ruby, dotnet, ubuntu, postgresql, aws-lambda) or an AI provider ' +
      '(openai, anthropic, google-gemini) with a model ID as the cycle.',
    inputSchema: {
      type: 'object',
      properties: {
        product: { type: 'string', pattern: PRODUCT_PATTERN, description: 'For example "nodejs", "aws-lambda" or "openai".' },
        cycle: { type: 'string', pattern: CYCLE_PATTERN, description: 'For example "18", "nodejs20.x" or "text-davinci-003".' },
      },
      required: ['product', 'cycle'],
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
  },
  {
    name: 'check_text',
    title: 'Check declarations in a piece of text',
    description:
      'Scans text as if it were one file, without reading the disk. The path chooses the scanners: ' +
      'Dockerfile, package.json, .nvmrc, go.mod, .github/workflows/ci.yml, template.yaml, main.tf or a source ' +
      'file such as app.ts for AI model IDs. Defaults to snippet.ts.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', maxLength: MAX_TEXT_CHARS, description: 'The file content to check.' },
        path: { type: 'string', minLength: 1, maxLength: 300, description: 'File name or repository-relative path. Default snippet.ts.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: { ...READ_ONLY, openWorldHint: true },
  },
];

/** The requested tool does not exist (JSON-RPC -32602 in protocol.ts). */
export class UnknownToolError extends Error {
  constructor() {
    super('Unknown tool.');
    this.name = 'UnknownToolError';
  }
}

class ToolInputError extends Error {}

function fail(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function stringArg(args: Record<string, unknown>, key: string, opts: { pattern?: RegExp; max: number; min?: number; optional?: boolean }): string | undefined {
  const value = args[key];
  if (value === undefined && opts.optional === true) return undefined;
  if (typeof value !== 'string') throw new ToolInputError(`"${key}" must be a string.`);
  if (value.length < (opts.min ?? 0)) throw new ToolInputError(`"${key}" must not be empty.`);
  if (value.length > opts.max) throw new ToolInputError(`"${key}" is longer than ${opts.max} characters.`);
  if (opts.pattern !== undefined && !opts.pattern.test(value)) throw new ToolInputError(`"${key}" has an invalid format.`);
  return value;
}

function onlyKeys(args: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(args).find(key => !allowed.includes(key));
  if (extra !== undefined) throw new ToolInputError('Unexpected argument.');
}

function compact(finding: Finding): Record<string, unknown> {
  const { artifact, eolInfo } = finding;
  return {
    status: finding.status,
    ecosystem: artifact.ecosystem,
    product: artifact.product,
    cycle: artifact.cycle,
    daysUntilEol: finding.daysUntilEol,
    eolDate: eolInfo.eolDate,
    supportDate: eolInfo.supportDate ?? null,
    successor: eolInfo.successor ?? null,
    supportPolicy: eolInfo.supportPolicy ?? null,
    sourceUrl: eolInfo.sourceUrl ?? null,
    locations: artifact.locations.map(l => `${l.file}:${l.line}`),
    migrationPlan: finding.migrationPlan,
  };
}

function scanResult(result: ScanResult, label: string): ToolResult {
  return {
    content: [{ type: 'text', text: `${renderText(result, label)}\nHook context: ${result.hookContext}\n` }],
    structuredContent: {
      source: label,
      summary: result.summary,
      hookContext: result.hookContext,
      findings: sortFindings(result.findings).map(compact),
      // Packages with no reliable lifecycle data: listed with their evidence, never evaluated.
      supportUnconfirmed: result.supportUnconfirmed.map(p => ({
        product: p.product,
        version: p.cycle,
        locations: p.locations.map(l => ({ at: `${l.file}:${l.line}`, evidence: l.evidence ?? 'version', raw: l.raw })),
      })),
      // Minimums and ranges: reported with their evidence, never evaluated.
      requirements: result.requirements.map(r => ({
        ecosystem: r.ecosystem,
        product: r.product,
        constraint: r.constraint,
        asWritten: r.asWritten === true,
        locations: r.locations.map(l => ({ at: `${l.file}:${l.line}`, evidence: l.evidence ?? 'version', raw: l.raw })),
      })),
    },
  };
}

function knownFailure(error: unknown): string | null {
  if (error instanceof ToolInputError || error instanceof TargetError || error instanceof ArchiveError || error instanceof InvalidGitHubUrlError) {
    return error.message;
  }
  return null;
}

async function scanRepoTool(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolResult> {
  onlyKeys(args, ['target']);
  const target = stringArg(args, 'target', { min: 1, max: 2048 }) as string;
  const opened = await openTarget(target, deps.fs ?? NODE_FS, deps.fetch);
  const result = await scanRepo({ fileReader: opened.reader, httpClient: deps.http, clock: deps.clock });
  return scanResult(result, opened.label);
}

async function checkEolTool(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolResult> {
  onlyKeys(args, ['product', 'cycle']);
  const product = stringArg(args, 'product', { pattern: new RegExp(PRODUCT_PATTERN), max: 100 }) as string;
  const cycle = stringArg(args, 'cycle', { pattern: new RegExp(CYCLE_PATTERN), max: 150 }) as string;
  const verdict = await lookupLifecycle(product, cycle, createEolFetcher(deps.http, deps.clock), deps.clock);
  const today = deps.clock.now().toISOString().slice(0, 10);
  const { eolInfo } = verdict;
  const lines = [`${verdict.status.toUpperCase()} ${describeFinding(verdict, `${product} ${cycle}`, today)}`];
  if (eolInfo.sourceUrl !== undefined) lines.push(`Source: ${eolInfo.sourceUrl}`);
  lines.push('', verdict.migrationPlan);
  return {
    content: [{ type: 'text', text: `${lines.join('\n')}\n` }],
    structuredContent: {
      status: verdict.status,
      product,
      cycle,
      daysUntilEol: verdict.daysUntilEol,
      eolDate: eolInfo.eolDate,
      supportDate: eolInfo.supportDate ?? null,
      successor: eolInfo.successor ?? null,
    supportPolicy: eolInfo.supportPolicy ?? null,
      sourceUrl: eolInfo.sourceUrl ?? null,
      migrationPlan: verdict.migrationPlan,
    },
  };
}

async function checkTextTool(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolResult> {
  onlyKeys(args, ['text', 'path']);
  const text = stringArg(args, 'text', { max: MAX_TEXT_CHARS }) as string;
  const path = normaliseArchivePath(stringArg(args, 'path', { min: 1, max: 300, optional: true }) ?? 'snippet.ts');
  if (path === '' || !isScanTarget(path)) {
    return fail('No scanner reads a file with that name. Use a path such as Dockerfile, package.json, go.mod, .github/workflows/ci.yml or app.ts.');
  }
  const bytes = new TextEncoder().encode(text);
  const reader: FileReader = { list: async () => [{ path, size: bytes.length, read: async () => bytes }] };
  const result = await scanRepo({ fileReader: reader, httpClient: deps.http, clock: deps.clock });
  return scanResult(result, `text checked as ${path}`);
}

const HANDLERS: Readonly<Record<string, (args: Record<string, unknown>, deps: ToolDeps) => Promise<ToolResult>>> = {
  scan_repo: scanRepoTool,
  check_eol: checkEolTool,
  check_text: checkTextTool,
};

/** Runs a tool. Throws UnknownToolError for a name that is not in TOOLS. */
export async function callTool(name: string, args: Record<string, unknown>, deps: ToolDeps): Promise<ToolResult> {
  const handler = Object.prototype.hasOwnProperty.call(HANDLERS, name) ? HANDLERS[name] : undefined;
  if (handler === undefined) throw new UnknownToolError();
  try {
    return await handler(args, deps);
  } catch (error) {
    return fail(knownFailure(error) ?? 'Unexpected error while checking.');
  }
}
