/**
 * Docker base image scanner.
 * Detects FROM lines in Dockerfile* and image: values in docker-compose*.yml.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';
import { dotnetCycle } from '../dotnetCycle.js';

const DECODER = new TextDecoder();

/**
 * Official image names whose endoflife.date slug differs. Other images
 * (python, ubuntu, ruby, nginx, redis, ...) already use the slug as their name.
 */
const DOCKER_IMAGE_PRODUCTS: Readonly<Record<string, string>> = {
  node: 'nodejs',
  golang: 'go',
  postgres: 'postgresql',
  mongo: 'mongodb',
};

/**
 * Parses a Docker image reference into (product, cycle).
 * Examples:
 *   "ubuntu:22.04"           → { product: "ubuntu",    cycle: "22.04" }
 *   "node:20-alpine"         → { product: "nodejs",     cycle: "20" }
 *   "python:3.11-slim"       → { product: "python",     cycle: "3.11" }
 *   "postgres:16"            → { product: "postgresql", cycle: "16" }
 *   "mcr.microsoft.com/dotnet/runtime:8.0" → { product: "dotnet", cycle: "8" }
 *   "scratch"                → null (no EOL concept)
 */
function parseImageRef(ref: string): { product: string; cycle: string } | null {
  // Strip digest
  const withoutDigest = ref.split('@')[0] ?? ref;
  // Separate name and tag
  const colonIdx = withoutDigest.lastIndexOf(':');
  if (colonIdx === -1) return null; // no tag → can't determine cycle

  const imageName = withoutDigest.slice(0, colonIdx);
  const tag = withoutDigest.slice(colonIdx + 1);

  if (!tag || tag === 'latest') return null; // 'latest' has no fixed EOL

  // Extract the numeric prefix from the tag for the cycle
  const cycleMatch = tag.match(/^(\d+(?:\.\d+)*)/);
  if (!cycleMatch || !cycleMatch[1]) return null;
  const rawCycle = cycleMatch[1];

  // Map well-known multi-segment image names to canonical products
  const nameLower = imageName.toLowerCase();

  if (nameLower.includes('dotnet/runtime') || nameLower.includes('dotnet/sdk') || nameLower.includes('dotnet/aspnet')) {
    return { product: 'dotnet', cycle: dotnetCycle(rawCycle) ?? rawCycle };
  }

  // Last path segment is the image name (e.g. "library/node" → "node"), mapped to
  // its endoflife.date slug where the two differ.
  const segments = nameLower.split('/');
  const image = segments[segments.length - 1] ?? imageName;
  const product = DOCKER_IMAGE_PRODUCTS[image] ?? image;

  // Normalise cycle: for most images keep only major.minor
  const cycleParts = rawCycle.split('.');
  const cycle =
    cycleParts.length >= 3
      ? `${cycleParts[0]}.${cycleParts[1]}`
      : rawCycle;

  return { product, cycle };
}

export async function dockerScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    // Dockerfile* files
    if (name === 'Dockerfile' || name.startsWith('Dockerfile.')) {
      const text = DECODER.decode(await file.read());
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // FROM <image> [AS <stage>]
        const match = line.match(/^\s*FROM\s+(\S+)/i);
        if (match && match[1] && match[1].toLowerCase() !== 'scratch') {
          const parsed = parseImageRef(match[1]);
          if (parsed) {
            const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
            artifacts.push({ ecosystem: 'docker', product: parsed.product, cycle: parsed.cycle, locations: [loc] });
          }
        }
      }
      continue;
    }

    // docker-compose*.yml
    if (name.startsWith('docker-compose') && (name.endsWith('.yml') || name.endsWith('.yaml'))) {
      const text = DECODER.decode(await file.read());
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // "    image: node:20-alpine"
        const match = line.match(/^\s*image:\s*["']?(\S+?)["']?\s*$/);
        if (match && match[1]) {
          const parsed = parseImageRef(match[1]);
          if (parsed) {
            const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
            artifacts.push({ ecosystem: 'docker', product: parsed.product, cycle: parsed.cycle, locations: [loc] });
          }
        }
      }
    }
  }

  return artifacts;
}
