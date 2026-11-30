#!/usr/bin/env node
/**
 * Obituario – MCP stdio server entry point. All logic lives in protocol.ts and
 * tools.ts so it can be tested. stdout carries only JSON-RPC messages.
 */

import { FetchHttpClient } from '../adapters/FetchHttpClient.js';
import { SystemClock } from '../adapters/SystemClock.js';
import { createMcpServer, serveLines } from './protocol.js';

const server = createMcpServer({ http: new FetchHttpClient(), clock: new SystemClock() });
await serveLines(process.stdin, line => void process.stdout.write(`${line}\n`), server);
