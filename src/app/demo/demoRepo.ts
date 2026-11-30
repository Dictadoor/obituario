/**
 * Obituario – the "haunted storefront" repository used by the offline demo.
 *
 * Every file is real input for the real scanners: the demo runs the full
 * scanRepo pipeline over these files, with lifecycle answers served from
 * recordedLifecycle.ts instead of the network.
 */

import type { Clock, FileEntry, FileReader } from '../../core/ports.js';
import { scanRepo } from '../../core/orchestrator.js';
import type { ScanOutcome } from '../types.js';
import { RECORDED_ON, recordedHttpClient } from './recordedLifecycle.js';

export const DEMO_NAME = 'haunted-storefront';

export const DEMO_FILES: Readonly<Record<string, string>> = {
  '.nvmrc': '18.20.4\n',
  'package.json': '{\n  "name": "haunted-storefront",\n  "private": true,\n  "engines": {\n    "node": ">=18"\n  }\n}\n',
  '.python-version': '3.11.9\n',
  'go.mod': 'module example.com/haunted-storefront\n\ngo 1.21\n',
  'Gemfile': "source 'https://rubygems.org'\n\nruby '3.2.4'\n\ngem 'sinatra'\n",
  'global.json': '{\n  "sdk": {\n    "version": "8.0.100"\n  }\n}\n',
  'Dockerfile':
    'FROM node:18-alpine AS build\nWORKDIR /app\nCOPY . .\nRUN npm ci && npm run build\n\nFROM ubuntu:22.04\nCOPY --from=build /app/dist /srv\n',
  '.github/workflows/ci.yml':
    'name: CI\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-22.04\n    steps:\n      - uses: actions/checkout@v3\n      - run: npm test\n',
  'template.yaml':
    "AWSTemplateFormatVersion: '2010-09-09'\nTransform: AWS::Serverless-2016-10-31\nResources:\n  Checkout:\n    Type: AWS::Serverless::Function\n    Properties:\n      Runtime: nodejs18.x\n      Handler: index.handler\n",
  'serverless.yml': 'service: receipts\nprovider:\n  name: aws\n  runtime: python3.12\n',
  'src/oracle.ts':
    "// Two models the storefront still calls.\nexport const legacyModel = 'text-davinci-003';\nexport const fastModel = 'gemini-2.0-flash';\n",
  'README.md': '# Haunted storefront\n\nA demo repository for Obituario.\n',
};

export function demoFileReader(): FileReader {
  const encoder = new TextEncoder();
  const entries: FileEntry[] = Object.entries(DEMO_FILES).map(([path, text]) => {
    const bytes = encoder.encode(text);
    return { path, size: bytes.length, read: async () => bytes };
  });
  return { list: async () => entries };
}

/** Scans the demo repository offline. Pass the real clock in the app, a fixed one in tests. */
export async function runDemo(clock: Clock): Promise<ScanOutcome> {
  const result = await scanRepo({ fileReader: demoFileReader(), httpClient: recordedHttpClient(), clock });
  return { result, source: { kind: 'demo', name: DEMO_NAME, recordedOn: RECORDED_ON } };
}
