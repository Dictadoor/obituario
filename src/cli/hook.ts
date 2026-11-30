/**
 * Obituario – Kiro PostFileSave hook (`obituario hook [--log <file>]`).
 *
 * Kiro runs the hook command from the project root and passes the event as JSON
 * on stdin. The saved file's path is read with readHookFilePath, which accepts
 * file_path / filePath / path / file, top level or nested under event / payload /
 * data. Only that one file is scanned.
 *
 * Exit codes follow Kiro's hook contract:
 *   0  nothing to report (not a declaration file, excluded, or nothing dead or critical)
 *   1  the saved file declares something dead or critical; stderr carries a short
 *      notice plus the compact hook context (≤ 512 chars), which Kiro hands to the agent
 * Unexpected failures also exit 0, so a network problem never blocks the agent;
 * they are written to stderr and, with --log, to the log file.
 */

import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { FetchHttpClient } from '../adapters/FetchHttpClient.js';
import { SystemClock } from '../adapters/SystemClock.js';
import { DEFAULT_ARCHIVE_LIMITS } from '../core/archiveLimits.js';
import { shouldExclude } from '../core/exclusions.js';
import { readHookFilePath } from '../core/hookContextReader.js';
import { scanRepo } from '../core/orchestrator.js';
import type { Clock, HttpClient } from '../core/ports.js';
import { hasDeathNotices, sortFindings } from '../core/report.js';
import { isScanTarget } from '../core/scanTargets.js';
import { describeFinding } from '../core/textReport.js';

export const HOOK_OK = 0;
export const HOOK_NOTICE = 1;

/** Kiro hook events are small; refuse anything larger than this on stdin. */
export const MAX_HOOK_INPUT_BYTES = 64 * 1024;

export interface HookFs {
  stat(path: string): Promise<{ isFile(): boolean; size: number }>;
  readFile(path: string): Promise<Uint8Array>;
  appendFile(path: string, text: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

export interface HookDeps {
  /** Reads the whole hook event from stdin. */
  stdin?: () => Promise<string>;
  /** Project root used when the event has no `cwd`. Defaults to process.cwd(). */
  cwd?: string;
  fs?: HookFs;
  http?: HttpClient;
  clock?: Clock;
  err?: (text: string) => void;
}

const NODE_HOOK_FS: HookFs = {
  stat: path => stat(path),
  readFile: async path => new Uint8Array(await readFile(path)),
  appendFile: (path, text) => appendFile(path, text, 'utf8'),
  mkdir: async path => {
    await mkdir(path, { recursive: true });
  },
};

/** Reads a stream to a string, failing once it passes `maxBytes`. */
export async function readStream(stream: AsyncIterable<Uint8Array | string>, maxBytes: number): Promise<string> {
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  for await (const chunk of stream) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    total += bytes.length;
    if (total > maxBytes) throw new Error('Hook input is too large.');
    text += decoder.decode(bytes, { stream: true });
  }
  return text + decoder.decode();
}

function eventCwd(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const cwd = (parsed as Record<string, unknown>)['cwd'];
      if (typeof cwd === 'string' && cwd !== '') return cwd;
    }
  } catch {
    // readHookFilePath reports unparseable input as "no file".
  }
  return null;
}

interface LogEntry {
  at: string;
  file: string | null;
  outcome: 'no-file' | 'skipped' | 'clean' | 'notice' | 'error';
  declarations?: number;
  dead?: number;
  critical?: number;
}

export async function runHook(args: readonly string[], deps: HookDeps = {}): Promise<number> {
  const fs = deps.fs ?? NODE_HOOK_FS;
  const clock = deps.clock ?? new SystemClock();
  const err = deps.err ?? (text => void process.stderr.write(text));
  const logIndex = args.indexOf('--log');
  const logPath = logIndex >= 0 ? args[logIndex + 1] : undefined;
  let root = deps.cwd ?? process.cwd();

  const log = async (entry: Omit<LogEntry, 'at'>): Promise<void> => {
    if (logPath === undefined) return;
    try {
      const path = resolve(root, logPath);
      await fs.mkdir(dirname(path));
      await fs.appendFile(path, `${JSON.stringify({ at: clock.now().toISOString(), ...entry })}\n`);
    } catch {
      // Logging is evidence only; never fail the hook because of it.
    }
  };

  let rel: string | null = null;
  try {
    const raw = await (deps.stdin ?? (() => readStream(process.stdin, MAX_HOOK_INPUT_BYTES)))();
    root = eventCwd(raw) ?? root;
    const filePath = readHookFilePath(raw);
    if (filePath === null) {
      await log({ file: null, outcome: 'no-file' });
      return HOOK_OK;
    }

    const absolute = isAbsolute(filePath) ? filePath : resolve(root, filePath);
    const inside = relative(root, absolute);
    rel = (inside.startsWith('..') || isAbsolute(inside) ? absolute : inside).replace(/\\/g, '/');

    const info = await fs.stat(absolute);
    if (!info.isFile() || info.size > DEFAULT_ARCHIVE_LIMITS.maxFileBytes || shouldExclude(rel, info.size) || !isScanTarget(rel)) {
      await log({ file: rel, outcome: 'skipped' });
      return HOOK_OK;
    }

    const bytes = await fs.readFile(absolute);
    const path = rel;
    const result = await scanRepo({
      fileReader: { list: async () => [{ path, size: bytes.length, read: async () => bytes }] },
      httpClient: deps.http ?? new FetchHttpClient(),
      clock,
    });
    const { dead, critical } = result.summary.byStatus;
    const counts = { declarations: result.summary.totalArtifacts, dead, critical };

    if (!hasDeathNotices(result)) {
      await log({ file: rel, outcome: 'clean', ...counts });
      return HOOK_OK;
    }

    const today = result.summary.scannedAt.slice(0, 10);
    const urgent = sortFindings(result.findings).filter(f => f.status === 'dead' || f.status === 'critical');
    const lines = [
      `Obituario: ${rel} declares ${urgent.length} dead or critical ${urgent.length === 1 ? 'dependency' : 'dependencies'}.`,
      ...urgent.map(f => {
        const name = `${f.artifact.product} ${f.artifact.cycle}`;
        const at = f.artifact.locations.map(l => `${l.file}:${l.line}`).join(', ');
        return `${f.status.toUpperCase()} ${describeFinding(f, name, today)} · ${at}`;
      }),
      `Hook context: ${result.hookContext}`,
    ];
    err(`${lines.join('\n')}\n`);
    await log({ file: rel, outcome: 'notice', ...counts });
    return HOOK_NOTICE;
  } catch {
    err('Obituario hook: could not check the saved file.\n');
    await log({ file: rel, outcome: 'error' });
    return HOOK_OK;
  }
}
