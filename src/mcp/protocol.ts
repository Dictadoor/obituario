/**
 * Obituario – Model Context Protocol server over stdio (JSON-RPC 2.0).
 *
 * Implements the parts of MCP a tools-only server needs: initialize (with
 * protocol version negotiation), ping, tools/list and tools/call. Messages are
 * newline-delimited JSON on stdin and stdout; nothing else is ever written to
 * stdout. Notifications are accepted and ignored. Batches are rejected, as the
 * 2025-06-18 revision removed them.
 */

import { callTool, TOOLS, UnknownToolError, type ToolDeps } from './tools.js';

/** Newest first. A client asking for an older supported version gets that version. */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'obituario', title: 'Obituario', version: '0.1.0' } as const;
export const MAX_MESSAGE_CHARS = 4 * 1024 * 1024;

const INSTRUCTIONS =
  'Obituario reports end-of-life status for runtimes, container images, GitHub Actions, AWS Lambda runtimes ' +
  'and AI model IDs. Use scan_repo for a directory, ZIP or public GitHub URL, check_eol for one product cycle, ' +
  'and check_text for pasted file content. Dates come only from endoflife.date and provider calendars; ' +
  'missing data is reported as unknown.';

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;

type Id = string | number | null;

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: Id;
  result?: unknown;
  error?: { code: number; message: string };
}

const error = (id: Id, code: number, message: string): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });
const success = (id: Id, result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface McpServer {
  /** Handles one parsed message; null means no response (notifications and client responses). */
  handle(message: unknown): Promise<JsonRpcResponse | null>;
}

export function createMcpServer(deps: ToolDeps): McpServer {
  return {
    async handle(message) {
      if (Array.isArray(message)) return error(null, INVALID_REQUEST, 'Batch requests are not supported.');
      if (!isRecord(message) || message['jsonrpc'] !== '2.0') return error(null, INVALID_REQUEST, 'Invalid request.');

      const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
      const method = message['method'];
      if (typeof method !== 'string') {
        // A response to a request we never sent, or garbage. Responses get no reply.
        return hasId && !('result' in message || 'error' in message) ? error(null, INVALID_REQUEST, 'Invalid request.') : null;
      }
      if (!hasId) return null; // notification: notifications/initialized, notifications/cancelled, ...

      const rawId = message['id'];
      if (typeof rawId !== 'string' && typeof rawId !== 'number') return error(null, INVALID_REQUEST, 'Invalid request id.');
      const id: Id = rawId;
      const params = message['params'];
      if (params !== undefined && !isRecord(params)) return error(id, INVALID_PARAMS, 'Params must be an object.');

      switch (method) {
        case 'initialize': {
          const requested = params?.['protocolVersion'];
          const protocolVersion =
            typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
              ? requested
              : SUPPORTED_PROTOCOL_VERSIONS[0];
          return success(id, {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions: INSTRUCTIONS,
          });
        }
        case 'ping':
          return success(id, {});
        case 'tools/list':
          return success(id, { tools: TOOLS });
        case 'tools/call': {
          const name = params?.['name'];
          const args = params?.['arguments'] ?? {};
          if (typeof name !== 'string') return error(id, INVALID_PARAMS, 'Tool name must be a string.');
          if (!isRecord(args)) return error(id, INVALID_PARAMS, 'Tool arguments must be an object.');
          try {
            return success(id, await callTool(name, args, deps));
          } catch (failure) {
            if (failure instanceof UnknownToolError) return error(id, INVALID_PARAMS, `Unknown tool: ${name.slice(0, 100)}`);
            return success(id, { content: [{ type: 'text', text: 'Unexpected error while checking.' }], isError: true });
          }
        }
        default:
          return error(id, METHOD_NOT_FOUND, 'Method not found.');
      }
    },
  };
}

/**
 * Serves newline-delimited JSON-RPC from `input`, writing one line per response.
 * Requests run concurrently; responses are written as they complete. Resolves
 * after `input` ends and every pending request has been answered.
 */
export async function serveLines(
  input: AsyncIterable<Uint8Array | string>,
  write: (line: string) => void,
  server: McpServer,
  maxMessageChars: number = MAX_MESSAGE_CHARS,
): Promise<void> {
  const pending = new Set<Promise<void>>();
  const respond = (response: JsonRpcResponse | null) => {
    if (response !== null) write(JSON.stringify(response));
  };

  const dispatch = (line: string) => {
    const text = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (text.trim() === '') return;
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      respond(error(null, PARSE_ERROR, 'Parse error.'));
      return;
    }
    const task = server.handle(message).then(respond, () => respond(error(null, INVALID_REQUEST, 'Invalid request.')));
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };

  const decoder = new TextDecoder();
  let buffer = '';
  let discarding = false;
  for await (const chunk of input) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (discarding) discarding = false;
      else dispatch(line);
      newline = buffer.indexOf('\n');
    }
    if (buffer.length > maxMessageChars) {
      if (!discarding) respond(error(null, INVALID_REQUEST, 'Message too large.'));
      discarding = true;
      buffer = '';
    }
  }
  buffer += decoder.decode();
  if (!discarding) dispatch(buffer);
  while (pending.size > 0) await Promise.all([...pending]);
}
