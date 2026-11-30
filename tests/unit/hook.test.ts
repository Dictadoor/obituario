/**
 * Obituario – the Kiro PostFileSave hook command (`obituario hook`).
 * Real files come from tests/fixtures/sample-repo; lifecycle data from the
 * 2026-11-29 recording at a clock fixed on that date.
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RECORDED_ON, recordedHttpClient } from '../../src/app/demo/recordedLifecycle.js';
import { HOOK_NOTICE, HOOK_OK, MAX_HOOK_INPUT_BYTES, parseHookArgs, readStream, runHook, type HookDeps, type HookFs } from '../../src/cli/hook.js';
import { EXIT_ERROR, runCli } from '../../src/cli/run.js';

const SAMPLE_REPO = fileURLToPath(new URL('../fixtures/sample-repo', import.meta.url));
const clock = { now: () => new Date(`${RECORDED_ON}T12:00:00Z`) };

function hook(event: unknown, extra: Partial<HookDeps> = {}) {
  const err: string[] = [];
  const run = runHook(extra.fs === undefined ? [] : ['--log', '.kiro/logs/hook.jsonl'], {
    stdin: async () => (typeof event === 'string' ? event : JSON.stringify(event)),
    cwd: SAMPLE_REPO,
    http: recordedHttpClient(),
    clock,
    err: text => void err.push(text),
    ...extra,
  });
  return run.then(code => ({ code, err: err.join('') }));
}

/** A real-disk filesystem that also records log writes. */
function recordingFs(overrides: Partial<HookFs> = {}): HookFs & { logs: string[]; dirs: string[]; written: Array<[string, string]> } {
  const logs: string[] = [];
  const dirs: string[] = [];
  const written: Array<[string, string]> = [];
  return {
    logs,
    dirs,
    written,
    stat: async path => (await import('node:fs/promises')).stat(path),
    readFile: async path => new Uint8Array(await (await import('node:fs/promises')).readFile(path)),
    appendFile: async (_path, text) => void logs.push(text),
    writeFile: async (path, text) => void written.push([path, text]),
    mkdir: async path => void dirs.push(path),
    ...overrides,
  };
}

describe('hook options for Kiro delivery', () => {
  const run = (args: string[], event: unknown, fs?: HookFs) => {
    const err: string[] = [];
    const out: string[] = [];
    return runHook(args, {
      stdin: async () => JSON.stringify(event),
      cwd: SAMPLE_REPO,
      http: recordedHttpClient(),
      clock,
      err: t => void err.push(t),
      out: t => void out.push(t),
      ...(fs === undefined ? {} : { fs }),
    }).then(code => ({ code, err: err.join(''), out: out.join('') }));
  };

  it('parses every flag and rejects anything else', () => {
    expect(parseHookArgs([])).toEqual({ noticeExit: 1, stream: 'stderr' });
    expect(parseHookArgs(['--log', 'a.jsonl', '--notice-file', 'n.txt', '--notice-exit', '0', '--stream', 'both'])).toEqual({
      logPath: 'a.jsonl', noticeFile: 'n.txt', noticeExit: 0, stream: 'both',
    });
    for (const bad of [['--notice-exit', '3'], ['--stream', 'file'], ['--log'], ['--log', '--stream'], ['--other', 'x']]) {
      expect(parseHookArgs(bad), bad.join(' ')).toBeNull();
    }
  });

  it('chooses the exit code and the stream for the notice', async () => {
    const stdout = await run(['--notice-exit', '0', '--stream', 'stdout'], { file_path: '.nvmrc' });
    expect(stdout).toMatchObject({ code: 0, err: '' });
    expect(stdout.out).toContain('DEAD nodejs 18');
    const both = await run(['--notice-exit', '2', '--stream', 'both'], { file_path: '.nvmrc' });
    expect(both.code).toBe(2);
    expect(both.err).toBe(both.out);
  });

  it('overwrites the notice file with the latest result for every outcome', async () => {
    const fs = recordingFs();
    await run(['--notice-file', '.kiro/logs/notice.txt'], { file_path: '.nvmrc' }, fs);
    await run(['--notice-file', '.kiro/logs/notice.txt'], { file_path: '.python-version' }, fs);
    await run(['--notice-file', '.kiro/logs/notice.txt'], { file_path: 'vendor/legacy/go.mod' }, fs);
    await run(['--notice-file', '.kiro/logs/notice.txt'], { file_path: 'missing/go.mod' }, fs);
    expect(fs.written.map(([path]) => path)).toEqual(Array(4).fill(join(SAMPLE_REPO, '.kiro', 'logs', 'notice.txt')));
    const [dead, clean, skipped, failed] = fs.written.map(([, text]) => text);
    expect(dead).toMatch(/^Saved: \.nvmrc\nChecked: 2026-11-29T12:00:00\.000Z\nObituario: \.nvmrc declares 1 dead or critical dependency\.\nDEAD nodejs 18/);
    expect(clean).toContain('Saved: .python-version\n');
    expect(clean).toContain('Nothing dead or critical (1 declarations checked).');
    expect(skipped).toContain('Not a declaration file');
    expect(failed).toContain('could not check this file');
  });

  it('survives a notice file that cannot be written', async () => {
    const fs = recordingFs({ writeFile: async () => { throw new Error('read-only'); } });
    expect((await run(['--notice-file', 'n.txt'], { file_path: '.nvmrc' }, fs)).code).toBe(1);
  });
});

describe('obituario hook', () => {
  it('flags a saved file that declares a dead runtime, with exit 1 and compact context', async () => {
    const { code, err } = await hook({ hook_event_name: 'PostFileSave', file_path: join(SAMPLE_REPO, '.nvmrc'), cwd: SAMPLE_REPO });
    expect(code).toBe(HOOK_NOTICE);
    const lines = err.trim().split('\n');
    expect(lines[0]).toBe('Obituario: .nvmrc declares 1 dead or critical dependency.');
    expect(lines[1]).toBe('DEAD nodejs 18 · end of life 2025-04-30 (578 days ago) · support ended 2023-10-18 · migrate to 26 · .nvmrc:1');
    const context = lines[2]?.replace('Hook context: ', '') ?? '';
    expect(context.length).toBeLessThanOrEqual(512);
    expect(JSON.parse(context)).toEqual({ dead: 1, critical: 0, top: [{ p: 'nodejs', c: '18', f: '.nvmrc:1' }] });
  });

  it('resolves a relative path against the event cwd, and nested event shapes', async () => {
    expect((await hook({ path: '.nvmrc', cwd: SAMPLE_REPO })).code).toBe(HOOK_NOTICE);
    expect((await hook({ event: { filePath: '.nvmrc' } })).code).toBe(HOOK_NOTICE);
    expect((await hook({ payload: { file: join(SAMPLE_REPO, '.nvmrc') } })).code).toBe(HOOK_NOTICE);
  });

  it('keeps the workflow path so the Actions scanner recognises it', async () => {
    const { code, err } = await hook({ file_path: '.github/workflows/ci.yml' });
    // ubuntu-22.04 is endangered and actions pins are unknown on 2026-11-29: nothing to report.
    expect(code).toBe(HOOK_OK);
    expect(err).toBe('');
  });

  it('stays silent for a clean file, a non-declaration file and an excluded path', async () => {
    expect(await hook({ file_path: '.python-version' })).toEqual({ code: HOOK_OK, err: '' });
    expect(await hook({ file_path: 'vendor/legacy/go.mod' })).toEqual({ code: HOOK_OK, err: '' });
    const readmeFs = recordingFs({ stat: async () => ({ isFile: () => true, size: 10 }) });
    expect(await hook({ file_path: 'README.md' }, { fs: readmeFs })).toEqual({ code: HOOK_OK, err: '' });
  });

  it('does nothing without a file path or with unparseable input', async () => {
    expect(await hook({ hook_event_name: 'PostFileSave' })).toEqual({ code: HOOK_OK, err: '' });
    expect(await hook('not json')).toEqual({ code: HOOK_OK, err: '' });
  });

  it('never blocks the agent on an unexpected failure', async () => {
    const { code, err } = await hook({ file_path: 'does-not-exist/package.json' });
    expect(code).toBe(HOOK_OK);
    expect(err).toBe('Obituario hook: could not check the saved file.\n');
  });

  it('writes one JSON line per run to the log, and survives log failures', async () => {
    const fs = recordingFs();
    await hook({ file_path: '.nvmrc' }, { fs });
    await hook({ file_path: '.python-version' }, { fs });
    await hook({}, { fs });
    expect(fs.dirs[0]).toBe(join(SAMPLE_REPO, '.kiro', 'logs'));
    expect(fs.logs.map(l => JSON.parse(l) as Record<string, unknown>)).toEqual([
      // Notice entries also record the exit code and stream used (added to diagnose Kiro delivery).
      { at: '2026-11-29T12:00:00.000Z', file: '.nvmrc', outcome: 'notice', declarations: 1, dead: 1, critical: 0, exit: 1, stream: 'stderr' },
      { at: '2026-11-29T12:00:00.000Z', file: '.python-version', outcome: 'clean', declarations: 1, dead: 0, critical: 0 },
      { at: '2026-11-29T12:00:00.000Z', file: null, outcome: 'no-file' },
    ]);

    const failing = recordingFs({ appendFile: async () => { throw new Error('disk full'); } });
    expect((await hook({ file_path: '.nvmrc' }, { fs: failing })).code).toBe(HOOK_NOTICE);
  });

  it('logs skipped and failed runs too', async () => {
    const fs = recordingFs();
    await hook({ file_path: 'vendor/legacy/go.mod' }, { fs });
    await hook({ file_path: 'missing/go.mod' }, { fs });
    expect(fs.logs.map(l => (JSON.parse(l) as { outcome: string }).outcome)).toEqual(['skipped', 'error']);
  });
});

describe('readStream', () => {
  async function* parts(...items: Array<string | Uint8Array>) {
    for (const item of items) yield item;
  }

  it('joins strings and multi-byte characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('ñandú');
    expect(await readStream(parts('{"a":', bytes.subarray(0, 1), bytes.subarray(1), '}'), 100)).toBe('{"a":ñandú}');
  });

  it('refuses input larger than the limit', async () => {
    await expect(readStream(parts('x'.repeat(MAX_HOOK_INPUT_BYTES + 1)), MAX_HOOK_INPUT_BYTES)).rejects.toThrow('too large');
  });
});

describe('obituario hook through the CLI', () => {
  it('validates its arguments', async () => {
    for (const argv of [['hook', '--bogus'], ['hook', '--log'], ['hook', '--log', '--json'], ['hook', 'x', 'y']]) {
      const err: string[] = [];
      expect(await runCli(argv, { io: { out: () => undefined, err: t => void err.push(t) } }), argv.join(' ')).toBe(EXIT_ERROR);
      expect(err.join('')).toContain('obituario hook [--log <file>]');
    }
  });

  it('runs the hook with the CLI dependencies', async () => {
    const err: string[] = [];
    const code = await runCli(['hook'], {
      io: { out: () => undefined, err: t => void err.push(t) },
      http: recordedHttpClient(),
      clock,
      hook: { stdin: async () => JSON.stringify({ file_path: '.nvmrc' }), cwd: SAMPLE_REPO },
    });
    expect(code).toBe(HOOK_NOTICE);
    expect(err.join('')).toContain('DEAD nodejs 18');
  });
});
