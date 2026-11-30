/**
 * Obituario – MCP server: JSON-RPC protocol, tools and stdio line framing.
 *
 * Lifecycle answers come from the endoflife.date recording of 2026-11-29
 * (src/app/demo/recordedLifecycle.ts), at a clock fixed on that date, so every
 * status and date below is exact. No network.
 */

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RECORDED_ON, recordedHttpClient } from '../../src/app/demo/recordedLifecycle.js';
import type { FetchLike } from '../../src/adapters/githubHttp.js';
import { lookupLifecycle, resolveEolInfo } from '../../src/core/lifecycle.js';
import { createEolFetcher } from '../../src/core/eolFetcher.js';
import type { HttpClient } from '../../src/core/ports.js';
import {
  createMcpServer,
  INVALID_PARAMS,
  INVALID_REQUEST,
  METHOD_NOT_FOUND,
  PARSE_ERROR,
  SERVER_INFO,
  serveLines,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
} from '../../src/mcp/protocol.js';
import { callTool, TOOLS, type ToolDeps, type ToolResult } from '../../src/mcp/tools.js';
import { makeZipball } from '../helpers/zip.js';

const SAMPLE_REPO = fileURLToPath(new URL('../fixtures/sample-repo', import.meta.url));
const clock = { now: () => new Date(`${RECORDED_ON}T12:00:00Z`) };
const deps: ToolDeps = { http: recordedHttpClient(), clock };
const offline: HttpClient = { get: async () => { throw new Error('network must not be used'); } };

const server = createMcpServer(deps);
const request = (method: string, params?: unknown, id: string | number = 1) =>
  server.handle({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });

async function call(name: string, args: Record<string, unknown>, d: ToolDeps = deps): Promise<ToolResult> {
  return callTool(name, args, d);
}

type Compact = { status: string; product: string; cycle: string; locations: string[]; successor: string | null; eolDate: string | null; supportDate: string | null; sourceUrl: string | null; migrationPlan: string };
const findings = (result: ToolResult) => (result.structuredContent?.['findings'] ?? []) as Compact[];

describe('initialize and basic methods', () => {
  it('echoes a supported protocol version', async () => {
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
      const response = await request('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'test', version: '1' } });
      expect(response?.result).toMatchObject({ protocolVersion: version, serverInfo: SERVER_INFO, capabilities: { tools: { listChanged: false } } });
      expect((response?.result as { instructions: string }).instructions).toContain('endoflife.date');
    }
  });

  it('answers an unknown or missing version with the newest supported one', async () => {
    for (const params of [{ protocolVersion: '2099-01-01' }, {}, undefined]) {
      const response = await request('initialize', params);
      expect((response?.result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0]);
    }
  });

  it('answers ping and keeps string and number ids', async () => {
    expect(await request('ping', undefined, 'abc')).toEqual({ jsonrpc: '2.0', id: 'abc', result: {} });
    expect((await request('ping', undefined, 7))?.id).toBe(7);
  });

  it('lists exactly the three read-only tools with object input schemas', async () => {
    const response = await request('tools/list');
    const tools = (response?.result as { tools: typeof TOOLS }).tools;
    expect(tools.map(t => t.name)).toEqual(['scan_repo', 'check_eol', 'check_text']);
    for (const tool of tools) {
      expect(tool.inputSchema['type']).toBe('object');
      expect(tool.inputSchema['additionalProperties']).toBe(false);
      expect(Array.isArray(tool.inputSchema['required'])).toBe(true);
      expect(tool.annotations['readOnlyHint']).toBe(true);
      expect(tool.description.length).toBeGreaterThan(40);
    }
  });
});

describe('JSON-RPC error handling', () => {
  const codeOf = (response: JsonRpcResponse | null) => response?.error?.code;

  it('rejects batches, non-objects, wrong versions and bad ids', async () => {
    expect(codeOf(await server.handle([{ jsonrpc: '2.0', id: 1, method: 'ping' }]))).toBe(INVALID_REQUEST);
    expect(codeOf(await server.handle('ping'))).toBe(INVALID_REQUEST);
    expect(codeOf(await server.handle({ jsonrpc: '1.0', id: 1, method: 'ping' }))).toBe(INVALID_REQUEST);
    expect(codeOf(await server.handle({ jsonrpc: '2.0', id: null, method: 'ping' }))).toBe(INVALID_REQUEST);
    expect(codeOf(await server.handle({ jsonrpc: '2.0', id: { x: 1 }, method: 'ping' }))).toBe(INVALID_REQUEST);
    expect(codeOf(await server.handle({ jsonrpc: '2.0', id: 1 }))).toBe(INVALID_REQUEST);
  });

  it('does not answer notifications or client responses', async () => {
    expect(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await server.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } })).toBeNull();
    expect(await server.handle({ jsonrpc: '2.0', id: 3, result: {} })).toBeNull();
    expect(await server.handle({ jsonrpc: '2.0', id: 3, error: { code: 1, message: 'x' } })).toBeNull();
  });

  it('reports unknown methods and malformed params', async () => {
    expect(codeOf(await request('resources/list'))).toBe(METHOD_NOT_FOUND);
    expect(codeOf(await request('tools/call', ['scan_repo']))).toBe(INVALID_PARAMS);
    expect(codeOf(await request('tools/call', { name: 42 }))).toBe(INVALID_PARAMS);
    expect(codeOf(await request('tools/call', { name: 'check_eol', arguments: ['nodejs'] }))).toBe(INVALID_PARAMS);
  });

  it('reports an unknown tool as invalid params, including prototype names', async () => {
    for (const name of ['delete_repo', 'constructor', '__proto__', 'toString']) {
      const response = await request('tools/call', { name, arguments: {} });
      expect(response?.error?.code, name).toBe(INVALID_PARAMS);
    }
  });
});

describe('check_text', () => {
  it('reads a Dockerfile and names a supported successor', async () => {
    const result = await call('check_text', { text: 'FROM node:18-alpine\nWORKDIR /app\n', path: 'Dockerfile' });
    expect(result.isError).toBeUndefined();
    const [node] = findings(result);
    expect(node).toMatchObject({ status: 'dead', product: 'nodejs', cycle: '18', locations: ['Dockerfile:1'], successor: '26', eolDate: '2025-04-30' });
    expect(node?.migrationPlan).toContain('**nodejs 26**');
    expect(result.content[0]?.text).toContain('DEAD       nodejs 18');
    expect(result.content[0]?.text).toContain('Hook context: {"dead":1');
  });

  it('defaults to a source file and finds AI model IDs offline', async () => {
    const result = await call('check_text', { text: 'const m = "text-davinci-003";\n' }, { http: offline, clock });
    expect(findings(result)[0]).toMatchObject({ status: 'dead', product: 'openai', cycle: 'text-davinci-003', locations: ['snippet.ts:1'], successor: 'gpt-3.5-turbo' });
    expect(result.structuredContent?.['source']).toBe('text checked as snippet.ts');
  });

  it('returns no findings for text without declarations', async () => {
    const result = await call('check_text', { text: 'export const x = 1;\n', path: 'src/x.ts' });
    expect(findings(result)).toEqual([]);
    expect(result.content[0]?.text).toContain('No declarations found.');
  });

  it.each([
    [{ text: 'FROM node:18', path: 'README.md' }, 'No scanner reads'],
    [{ text: 'x', path: '../../etc/passwd.ts' }, 'unsafe file path'],
    [{ text: 'x', path: '' }, 'must not be empty'],
    [{ text: 42 }, '"text" must be a string'],
    [{ text: 'x', extra: true }, 'Unexpected argument'],
    [{ text: 'x'.repeat(1_048_577) }, 'longer than'],
  ])('rejects %j with a clear message', async (args, message) => {
    const result = await call('check_text', args as Record<string, unknown>);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(message);
  });
});

describe('check_eol', () => {
  it('reports a dead runtime with its successor, citation and plan', async () => {
    const result = await call('check_eol', { product: 'nodejs', cycle: '18' });
    expect(result.structuredContent).toMatchObject({
      status: 'dead', daysUntilEol: -578, eolDate: '2025-04-30', successor: '26', sourceUrl: 'https://endoflife.date/nodejs',
    });
    expect(result.content[0]?.text).toMatch(/^DEAD nodejs 18 · end of life 2025-04-30 \(578 days ago\)/);
    expect(result.content[0]?.text).toContain('Source: https://endoflife.date/nodejs');
    expect(result.content[0]?.text).toContain('SHALL');
  });

  it('keeps Lambda support and end-of-life dates apart and cites AWS', async () => {
    const result = await call('check_eol', { product: 'aws-lambda', cycle: 'nodejs18.x' });
    expect(result.structuredContent).toMatchObject({
      status: 'endangered', eolDate: '2027-08-31', supportDate: '2025-09-01', successor: 'nodejs24.x',
      sourceUrl: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html',
    });
    expect(result.content[0]?.text).toContain('support ended 2025-09-01');
  });

  it('uses the provider calendar for AI models without any network call', async () => {
    const result = await call('check_eol', { product: 'anthropic', cycle: 'claude-instant-1.2' }, { http: offline, clock });
    expect(result.structuredContent).toMatchObject({ status: 'dead', eolDate: '2024-11-06', successor: 'claude-3-haiku-20240307' });
  });

  it('reports unknown, with no invented date or citation, when there is no data', async () => {
    const result = await call('check_eol', { product: 'actions/checkout', cycle: '3' });
    expect(result.structuredContent).toMatchObject({ status: 'unknown', eolDate: null, sourceUrl: null, successor: null });
    expect(result.content[0]?.text).toContain('no lifecycle data found');
  });

  it.each([
    [{ product: 'node js', cycle: '18' }],
    [{ product: 'nodejs' }],
    [{ product: 'nodejs', cycle: '18;rm -rf /' }],
    [{ product: 'nodejs', cycle: '18', ref: 'x' }],
  ])('rejects invalid arguments %j', async args => {
    const result = await call('check_eol', args as Record<string, unknown>);
    expect(result.isError).toBe(true);
  });
});

describe('scan_repo', () => {
  it('scans a local directory with exact file:line and hook context', async () => {
    const result = await call('scan_repo', { target: SAMPLE_REPO });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent?.['source']).toBe(SAMPLE_REPO);
    const node18 = findings(result).find(f => f.product === 'nodejs' && f.locations.includes('.nvmrc:1'));
    expect(node18).toMatchObject({ status: 'dead', successor: '26' });
    const hookContext = JSON.parse(result.structuredContent?.['hookContext'] as string) as { dead: number };
    expect(hookContext.dead).toBeGreaterThan(0);
    expect(findings(result).some(f => f.locations.some(l => l.startsWith('vendor/')))).toBe(false);
    const statuses = findings(result).map(f => f.status);
    expect(statuses.indexOf('dead')).toBeLessThan(statuses.lastIndexOf('unknown'));
  });

  it('downloads a public GitHub repository through the zipball transport', async () => {
    const urls: string[] = [];
    const fetch: FetchLike = async url => {
      urls.push(url);
      return new Response(makeZipball({ '.nvmrc': '18\n' }) as BodyInit);
    };
    const result = await call('scan_repo', { target: 'https://github.com/octo/hello' }, { ...deps, fetch });
    expect(urls).toEqual(['https://api.github.com/repos/octo/hello/zipball']);
    expect(result.structuredContent?.['source']).toBe('github.com/octo/hello');
    expect(findings(result)[0]?.locations).toEqual(['.nvmrc:1']);
  });

  it('reports a missing target and a token-bearing URL without echoing them', async () => {
    const missing = await call('scan_repo', { target: `${SAMPLE_REPO}-missing-ghp_SECRET` });
    expect(missing.isError).toBe(true);
    expect(missing.content[0]?.text).toBe('Cannot read the target: no such file or directory.');

    const token = await call('scan_repo', { target: 'https://ghp_SECRET@github.com/octo/hello' });
    expect(token.isError).toBe(true);
    expect(token.content[0]?.text).not.toContain('ghp_SECRET');
  });

  it('turns an unexpected failure into a fixed tool error', async () => {
    const broken = { http: recordedHttpClient(), clock: { now: () => { throw new Error('ghp_LEAK'); } } };
    const result = await call('scan_repo', { target: SAMPLE_REPO }, broken);
    expect(result).toEqual({ content: [{ type: 'text', text: 'Unexpected error while checking.' }], isError: true });
  });

  it('is reachable through tools/call', async () => {
    const response = await request('tools/call', { name: 'scan_repo', arguments: { target: SAMPLE_REPO } });
    expect((response?.result as ToolResult).structuredContent?.['source']).toBe(SAMPLE_REPO);
  });
});

describe('lifecycle lookup shared with the orchestrator', () => {
  it('omits a calendar successor that names the model itself', async () => {
    const info = await resolveEolInfo('openai', 'gpt-4o', true, createEolFetcher(offline));
    expect(info.noEolPlanned).toBe(true);
    expect(info.successor).toBeUndefined();
  });

  it('returns unknown for a model the calendar does not list', async () => {
    const verdict = await lookupLifecycle('openai', 'gpt-99', createEolFetcher(offline), clock);
    expect(verdict.status).toBe('unknown');
  });
});

describe('serveLines (stdio framing)', () => {
  async function* chunks(...parts: Array<string | Uint8Array>): AsyncGenerator<string | Uint8Array> {
    for (const part of parts) yield part;
  }

  async function serve(parts: Array<string | Uint8Array>, max?: number): Promise<JsonRpcResponse[]> {
    const lines: string[] = [];
    await serveLines(chunks(...parts), line => lines.push(line), server, max);
    for (const line of lines) expect(line.includes('\n')).toBe(false);
    return lines.map(line => JSON.parse(line) as JsonRpcResponse);
  }

  const msg = (id: number, method = 'ping', params?: unknown) =>
    JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });

  it('splits messages across chunk boundaries, CRLF, bytes and a final line without newline', async () => {
    const two = `${msg(1)}\r\n${msg(2)}\n`;
    const bytes = new TextEncoder().encode(`${msg(3)}\n`);
    const out = await serve([two.slice(0, 7), two.slice(7, 40), two.slice(40), bytes.subarray(0, 5), bytes.subarray(5), msg(4)]);
    expect(out.map(r => r.id).sort()).toEqual([1, 2, 3, 4]);
  });

  it('answers a parse error and keeps going; ignores blank lines and notifications', async () => {
    const out = await serve([`{not json\n\n   \n${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n${msg(5)}\n`]);
    expect(out).toEqual([
      { jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'Parse error.' } },
      { jsonrpc: '2.0', id: 5, result: {} },
    ]);
  });

  it('rejects an oversize message once and recovers at the next line', async () => {
    const big = `{"jsonrpc":"2.0","id":9,"method":"ping","params":{"x":"${'a'.repeat(300)}"}}`;
    const out = await serve([big.slice(0, 150), big.slice(150), `\n${msg(10)}\n`], 100);
    expect(out[0]?.error?.message).toBe('Message too large.');
    expect(out.slice(1)).toEqual([{ jsonrpc: '2.0', id: 10, result: {} }]);
  });

  it('runs a full session and waits for slow tool calls before resolving', async () => {
    const out = await serve([
      `${msg(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })}\n`,
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`,
      `${msg(2, 'tools/list')}\n`,
      `${msg(3, 'tools/call', { name: 'scan_repo', arguments: { target: SAMPLE_REPO } })}\n`,
      `${msg(4, 'tools/call', { name: 'check_eol', arguments: { product: 'nodejs', cycle: '18' } })}\n`,
    ]);
    expect(out.map(r => r.id).sort()).toEqual([1, 2, 3, 4]);
    expect(out.every(r => r.error === undefined)).toBe(true);
  });
});
