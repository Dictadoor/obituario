/**
 * Obituario – command-line interface (NFR-10).
 *
 *   obituario scan <directory | archive.zip | https://github.com/owner/repo> [--json]
 *   obituario hook [--log <file>]      (Kiro PostFileSave hook, see hook.ts)
 *
 * `scan` exit codes: 0 when nothing is dead or critical, 1 when at least one
 * finding is dead or critical, 2 on a usage error or when the target cannot be read.
 *
 * GitHub targets use the zipball transport (GitHubArchiveLoader), which works
 * in Node; browsers use the tree transport instead. Error output is limited to
 * fixed messages and never echoes a URL, so a pasted token cannot leak.
 */

import { FetchHttpClient } from '../adapters/FetchHttpClient.js';
import type { FetchLike } from '../adapters/githubHttp.js';
import { NODE_FS, openTarget, TargetError, type TargetFs } from '../adapters/openTarget.js';
import { SystemClock } from '../adapters/SystemClock.js';
import { ArchiveError } from '../core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../core/githubUrl.js';
import { scanRepo } from '../core/orchestrator.js';
import type { Clock, HttpClient } from '../core/ports.js';
import { hasDeathNotices } from '../core/report.js';
import { renderText } from '../core/textReport.js';
import { runHook, type HookDeps } from './hook.js';

export { renderText } from '../core/textReport.js';

export const EXIT_OK = 0;
export const EXIT_DEATH_NOTICES = 1;
export const EXIT_ERROR = 2;

export const USAGE = `Usage: obituario scan <directory | archive.zip | https://github.com/owner/repo> [--json]
       obituario hook [--log <file>]

Reads runtime, base image, CI, Lambda and AI model declarations and reports their
end-of-life status from endoflife.date and official provider calendars.

"hook" is the Kiro PostFileSave hook: it reads the hook event from stdin and
checks only the saved file.

Exit codes for "scan":
  0  nothing dead or critical
  1  at least one dead or critical finding
  2  usage error, or the target could not be read
`;

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

/** Kept for compatibility with existing callers; same shape as TargetFs. */
export type CliFs = TargetFs;

export interface CliDeps {
  io?: CliIo;
  fs?: CliFs;
  http?: HttpClient;
  clock?: Clock;
  /** fetch used for GitHub downloads. */
  fetch?: FetchLike;
  /** Dependencies for the `hook` command. */
  hook?: HookDeps;
}

const STDIO: CliIo = {
  out: text => void process.stdout.write(text),
  err: text => void process.stderr.write(text),
};

function describe(error: unknown): string {
  if (error instanceof TargetError || error instanceof ArchiveError || error instanceof InvalidGitHubUrlError) {
    return error.message;
  }
  return 'Unexpected error while scanning.';
}

export async function runCli(argv: readonly string[], deps: CliDeps = {}): Promise<number> {
  const io = deps.io ?? STDIO;

  if (argv[0] === 'hook') {
    const logIndex = argv.indexOf('--log');
    const valid = argv.length === 1 || (argv.length === 3 && logIndex === 1 && argv[2] !== undefined && !argv[2].startsWith('-'));
    if (!valid) {
      io.err(USAGE);
      return EXIT_ERROR;
    }
    return runHook(argv.slice(1), { err: io.err, ...(deps.http ? { http: deps.http } : {}), ...(deps.clock ? { clock: deps.clock } : {}), ...deps.hook });
  }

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
