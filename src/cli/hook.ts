/**
 * Obituario – Kiro PostFileSave hook (`obituario hook [--log <file>]`).
 *
 * Kiro runs the hook command from the project root and passes the event as JSON
 * on stdin. The saved file's path is read with readHookFilePath, which accepts
 * file_path / filePath / path / file, top level or nested under event / payload /
 * data. Only that one file is scanned.
 *
 * When the saved file declares something dead or critical, the hook writes a
 * short notice plus the compact hook context (≤ 512 chars) to stderr (or stdout,
 * see --stream) and exits with --notice-exit (default 1). Otherwise it exits 0.
 * Unexpected failures also exit 0, so a network problem never blocks the agent.
 *
 * Delivery to the Kiro agent (measured 2026-11-30): Kiro does not forward the
 * output of a PostFileSave *command* hook to the agent; exit 1 + stderr,
 * exit 2 + stderr and exit 0 + stdout were all tried. It does append a
 * PostFileSave *agent* hook's prompt. The workspace therefore runs this command
 * with `--notice-file .kiro/logs/obituario-notice.txt --notice-exit 0`, and a
 * companion agent hook tells the agent to read that file.
 */

import { appendFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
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
  writeFile(path: string, text: string): Promise<void>;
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
  out?: (text: string) => void;
}

const NODE_HOOK_FS: HookFs = {
  stat: path => stat(path),
  readFile: async path => new Uint8Array(await readFile(path)),
  appendFile: (path, text) => appendFile(path, text, 'utf8'),
  writeFile: (path, text) => writeFile(path, text, 'utf8'),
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
  /** For notices: the exit code returned and where the notice was written. */
  exit?: number;
  stream?: HookOptions['stream'];
}

export interface HookOptions {
  logPath?: string;
  /**
   * File overwritten on every run with the latest result, for a companion
   * Kiro agent hook to read. Measured in Kiro on 2026-11-30: output of a
   * PostFileSave *command* hook never reaches the agent (exit 1 + stderr,
   * exit 2 + stderr and exit 0 + stdout were all tried), while a PostFileSave
   * *agent* hook's prompt does.
   */
  noticeFile?: string;
  /** Exit code used when the saved file declares something dead or critical. */
  noticeExit: number;
  /** Where the notice is written. */
  stream: 'stderr' | 'stdout' | 'both';
}

export const DEFAULT_HOOK_OPTIONS: HookOptions = { noticeExit: HOOK_NOTICE, stream: 'stderr' };

/** Parses `[--log <file>] [--notice-exit <0|1|2>] [--stream stderr|stdout|both]`; null when invalid. */
export function parseHookArgs(args: readonly string[]): HookOptions | null {
  const options: HookOptions = { ...DEFAULT_HOOK_OPTIONS };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (value === undefined || value.startsWith('-')) return null;
    if (flag === '--log') options.logPath = value;
    else if (flag === '--notice-file') options.noticeFile = value;
    else if (flag === '--notice-exit' && /^[012]$/.test(value)) options.noticeExit = Number(value);
    else if (flag === '--stream' && (value === 'stderr' || value === 'stdout' || value === 'both')) options.stream = value;
    else return null;
  }
  return options;
}

export async function runHook(args: readonly string[], deps: HookDeps = {}): Promise<number> {
  const fs = deps.fs ?? NODE_HOOK_FS;
  const clock = deps.clock ?? new SystemClock();
  const err = deps.err ?? (text => void process.stderr.write(text));
  const out = deps.out ?? (text => void process.stdout.write(text));
  const options = parseHookArgs(args) ?? DEFAULT_HOOK_OPTIONS;
  const logPath = options.logPath;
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

  /** Overwrites the notice file with the latest result, naming the saved file and time. */
  const writeNotice = async (file: string, body: string): Promise<void> => {
    if (options.noticeFile === undefined) return;
    try {
      const path = resolve(root, options.noticeFile);
      await fs.mkdir(dirname(path));
      await fs.writeFile(path, `Saved: ${file}\nChecked: ${clock.now().toISOString()}\n${body}`);
    } catch {
      // Same policy as the log: never fail the hook because of it.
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
      await writeNotice(rel, 'Not a declaration file Obituario reads; nothing to report.\n');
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
      await writeNotice(rel, `Nothing dead or critical (${counts.declarations} declarations checked).\n`);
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
    const notice = `${lines.join('\n')}\n`;
    if (options.stream !== 'stdout') err(notice);
    if (options.stream !== 'stderr') out(notice);
    await log({ file: rel, outcome: 'notice', ...counts, exit: options.noticeExit, stream: options.stream });
    await writeNotice(rel, notice);
    return options.noticeExit;
  } catch {
    err('Obituario hook: could not check the saved file.\n');
    await log({ file: rel, outcome: 'error' });
    if (rel !== null) await writeNotice(rel, 'Obituario could not check this file.\n');
    return HOOK_OK;
  }
}
