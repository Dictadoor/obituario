/**
 * Obituario – command-line interface (NFR-10).
 *
 *   obituario scan <directory | archive.zip | https://github.com/owner/repo> [--json]
 *
 * Exit codes: 0 when nothing is dead or critical, 1 when at least one finding is
 * dead or critical, 2 on a usage error or when the target cannot be read.
 *
 * GitHub targets use the zipball transport (GitHubArchiveLoader), which works
 * in Node; browsers use the tree transport instead. Error output is limited to
 * fixed messages and never echoes a URL, so a pasted token cannot leak.
 */

import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { FetchHttpClient } from '../adapters/FetchHttpClient.js';
import { loadGitHubArchive } from '../adapters/GitHubArchiveLoader.js';
import type { FetchLike } from '../adapters/githubHttp.js';
import { NodeFileReader } from '../adapters/NodeFileReader.js';
import { SystemClock } from '../adapters/SystemClock.js';
import { ZipFileReader } from '../adapters/ZipFileReader.js';
import { ArchiveError, DEFAULT_ARCHIVE_LIMITS } from '../core/archiveLimits.js';
import { InvalidGitHubUrlError, parseGitHubUrl } from '../core/githubUrl.js';
import type { Finding, ScanResult } from '../core/models.js';
import { scanRepo } from '../core/orchestrator.js';
import type { Clock, FileReader, HttpClient } from '../core/ports.js';
import { hasDeathNotices, sortFindings } from '../core/report.js';

export const EXIT_OK = 0;
export const EXIT_DEATH_NOTICES = 1;
export const EXIT_ERROR = 2;

export const USAGE = `Usage: obituario scan <directory | archive.zip | https://github.com/owner/repo> [--json]

Reads runtime, base image, CI, Lambda and AI model declarations and reports their
end-of-life status from endoflife.date and official provider calendars.

Exit codes:
  0  nothing dead or critical
  1  at least one dead or critical finding
  2  usage error, or the target could not be read
`;

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

export interface CliFs {
  stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; size: number }>;
  readFile(path: string): Promise<Uint8Array>;
}

export interface CliDeps {
  io?: CliIo;
  fs?: CliFs;
  http?: HttpClient;
  clock?: Clock;
  /** fetch used for GitHub downloads. */
  fetch?: FetchLike;
}

class CliError extends Error {}

const NODE_FS: CliFs = {
  stat: path => stat(path),
  readFile: async path => new Uint8Array(await readFile(path)),
};

const STDIO: CliIo = {
  out: text => void process.stdout.write(text),
  err: text => void process.stderr.write(text),
};

interface Target {
  reader: FileReader;
  label: string;
}

function looksLikeUrl(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) || /^(www\.)?github\.com\//i.test(target);
}

async function openTarget(target: string, fs: CliFs, fetch: FetchLike | undefined): Promise<Target> {
  if (looksLikeUrl(target)) {
    const repo = parseGitHubUrl(target);
    const loaded = await loadGitHubArchive(repo, fetch === undefined ? {} : { fetch });
    const ref = repo.ref === null ? '' : ` (${repo.ref})`;
    return { reader: loaded.reader, label: `github.com/${repo.owner}/${repo.repo}${ref}` };
  }

  const path = resolve(target);
  let info: Awaited<ReturnType<CliFs['stat']>>;
  try {
    info = await fs.stat(path);
  } catch {
    throw new CliError('Cannot read the target: no such file or directory.');
  }
  if (info.isDirectory()) return { reader: new NodeFileReader(path), label: target };
  if (info.isFile() && /\.zip$/i.test(path)) {
    if (info.size > DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes) {
      throw new ArchiveError('archive-too-large', 'The archive is larger than the allowed size.');
    }
    return { reader: new ZipFileReader(await fs.readFile(path)), label: target };
  }
  throw new CliError('The target must be a directory, a .zip archive or a GitHub repository URL.');
}

function describe(error: unknown): string {
  if (error instanceof CliError || error instanceof ArchiveError || error instanceof InvalidGitHubUrlError) {
    return error.message;
  }
  return 'Unexpected error while scanning.';
}

function line(finding: Finding, today: string): string {
  const { eolInfo, daysUntilEol } = finding;
  const name = `${finding.artifact.product} ${finding.artifact.cycle}`;
  const parts = [name];
  if (eolInfo.eolDate !== null) {
    const when = daysUntilEol === null ? '' : daysUntilEol < 0 ? ` (${-daysUntilEol} days ago)` : ` (in ${daysUntilEol} days)`;
    parts.push(`end of life ${eolInfo.eolDate}${when}`);
  } else if (eolInfo.noEolPlanned === true) {
    parts.push('no end of life announced');
  } else if (finding.status === 'dead') {
    parts.push('end of life confirmed, date not recorded');
  } else {
    parts.push('no lifecycle data found');
  }
  const support = eolInfo.supportDate;
  if (support !== undefined && support !== null) {
    parts.push(support <= today ? `support ended ${support}` : `support until ${support}`);
  }
  if (eolInfo.successor !== undefined) parts.push(`migrate to ${eolInfo.successor}`);
  return parts.join(' · ');
}

/** Plain-text broadsheet for terminals. */
export function renderText(result: ScanResult, label: string): string {
  const { byStatus, totalArtifacts, scannedAt } = result.summary;
  const out = [
    `OBITUARIO · ${scannedAt.slice(0, 10)}`,
    `Source: ${label}`,
    `${totalArtifacts} declarations: ${byStatus.dead} deceased, ${byStatus.critical} critical, ` +
      `${byStatus.endangered} endangered, ${byStatus.alive} alive, ${byStatus.unknown} unknown`,
    '',
  ];
  const today = scannedAt.slice(0, 10);
  for (const finding of sortFindings(result.findings)) {
    out.push(`${finding.status.toUpperCase().padEnd(10)} ${line(finding, today)}`);
    out.push(`           ${finding.artifact.locations.map(l => `${l.file}:${l.line}`).join(', ')}`);
    if (finding.eolInfo.sourceUrl !== undefined) out.push(`           ${finding.eolInfo.sourceUrl}`);
  }
  if (result.findings.length === 0) out.push('No declarations found.');
  return `${out.join('\n')}\n`;
}

export async function runCli(argv: readonly string[], deps: CliDeps = {}): Promise<number> {
  const io = deps.io ?? STDIO;
  const args = argv.filter(arg => arg !== '--json');
  const json = args.length !== argv.length;

  if (args[0] === '--help' || args[0] === '-h' || args[0] === 'help') {
    io.out(USAGE);
    return EXIT_OK;
  }
  const target = args[1];
  if (args[0] !== 'scan' || target === undefined || args.length !== 2 || target.startsWith('-')) {
    io.err(USAGE);
    return EXIT_ERROR;
  }

  try {
    const opened = await openTarget(target, deps.fs ?? NODE_FS, deps.fetch);
    const result = await scanRepo({
      fileReader: opened.reader,
      httpClient: deps.http ?? new FetchHttpClient(),
      clock: deps.clock ?? new SystemClock(),
    });
    io.out(json ? `${JSON.stringify({ source: opened.label, ...result }, null, 2)}\n` : renderText(result, opened.label));
    return hasDeathNotices(result) ? EXIT_DEATH_NOTICES : EXIT_OK;
  } catch (error) {
    io.err(`obituario: ${describe(error)}\n`);
    return EXIT_ERROR;
  }
}
