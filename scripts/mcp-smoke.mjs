/**
 * Obituario – MCP stdio smoke test against the built server (dist-cli/mcp/server.js).
 *
 * Spawns the server as a child process, exactly as an MCP client does, and
 * speaks newline-delimited JSON-RPC over its stdin and stdout.
 *
 *   node scripts/mcp-smoke.mjs [--online] [--evidence <file>]
 *
 * Default checks need no network (CI). --online adds check_eol and scan_repo
 * against live endoflife.date. --evidence writes the transcript as JSON.
 */

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const online = process.argv.includes('--online');
const evidenceIndex = process.argv.indexOf('--evidence');
const evidencePath = evidenceIndex >= 0 ? process.argv[evidenceIndex + 1] : undefined;

const child = spawn(process.execPath, ['dist-cli/mcp/server.js'], { stdio: ['pipe', 'pipe', 'pipe'] });
let stdoutBuffer = '';
let stderr = '';
const nonJsonStdout = [];
const waiting = new Map();
child.stderr.on('data', chunk => { stderr += chunk; });
child.stdout.on('data', chunk => {
  stdoutBuffer += chunk;
  let newline = stdoutBuffer.indexOf('\n');
  while (newline !== -1) {
    const line = stdoutBuffer.slice(0, newline);
    stdoutBuffer = stdoutBuffer.slice(newline + 1);
    try {
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    } catch {
      nonJsonStdout.push(line);
    }
    newline = stdoutBuffer.indexOf('\n');
  }
});

let nextId = 1;
const transcript = [];
function send(method, params) {
  const id = nextId++;
  const message = { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 60000);
    waiting.set(id, response => {
      clearTimeout(timer);
      transcript.push({ request: message, response });
      resolve(response);
    });
    child.stdin.write(`${JSON.stringify(message)}\n`);
  });
}
function notify(method) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
}

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) });

try {
  const init = await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'obituario-smoke', version: '1' } });
  check('initialize negotiates 2025-06-18', init.result?.protocolVersion === '2025-06-18', init.result?.serverInfo);
  notify('notifications/initialized');

  const list = await send('tools/list');
  const names = (list.result?.tools ?? []).map(t => t.name);
  check('tools/list returns scan_repo, check_eol, check_text', names.join(',') === 'scan_repo,check_eol,check_text', names);

  const text = await send('tools/call', { name: 'check_text', arguments: { text: 'const m = "text-davinci-003";\n', path: 'src/llm.ts' } });
  const ai = text.result?.structuredContent?.findings?.[0];
  check('check_text finds a retired AI model offline', ai?.status === 'dead' && ai?.successor === 'gpt-3.5-turbo' && ai?.locations?.[0] === 'src/llm.ts:1', ai);

  const bad = await send('tools/call', { name: 'check_text', arguments: { text: 'x', path: 'README.md' } });
  check('invalid tool input is an isError result', bad.result?.isError === true);

  const unknown = await send('tools/call', { name: 'drop_tables', arguments: {} });
  check('unknown tool is JSON-RPC -32602', unknown.error?.code === -32602);

  const missing = await send('nope/method');
  check('unknown method is JSON-RPC -32601', missing.error?.code === -32601);

  if (online) {
    const eol = await send('tools/call', { name: 'check_eol', arguments: { product: 'aws-lambda', cycle: 'nodejs18.x' } });
    const sc = eol.result?.structuredContent;
    check('check_eol (live) keeps Lambda support and EOL dates and cites AWS',
      sc?.supportDate === '2025-09-01' && sc?.eolDate === '2027-08-31' && /aws\.amazon\.com/.test(sc?.sourceUrl ?? ''), sc);

    const scan = await send('tools/call', { name: 'scan_repo', arguments: { target: 'tests/fixtures/sample-repo' } });
    const summary = scan.result?.structuredContent?.summary;
    check('scan_repo (live) scans the sample repository', summary?.totalArtifacts > 0 && summary?.byStatus?.dead > 0, summary);
  }
} catch (error) {
  check('session completed', false, String(error));
}

child.stdin.end();
const exitCode = await new Promise(resolve => child.on('close', resolve));
check('server exits cleanly when stdin closes', exitCode === 0, { exitCode });
check('stdout carried only JSON-RPC', nonJsonStdout.length === 0 && stdoutBuffer.trim() === '', nonJsonStdout);
check('nothing on stderr', stderr === '', stderr);

const passed = checks.every(c => c.ok);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
if (evidencePath !== undefined) {
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify({ at: new Date().toISOString(), node: process.version, online, passed, checks, transcript }, null, 2)}\n`);
}
process.exit(passed ? 0 : 1);
