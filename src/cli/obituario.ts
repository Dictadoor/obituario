#!/usr/bin/env node
/**
 * Obituario – CLI entry point. All logic lives in run.ts so it can be tested.
 */

import { runCli } from './run.js';

process.exitCode = await runCli(process.argv.slice(2));
