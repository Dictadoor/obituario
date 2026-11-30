/**
 * Docker base image scanner.
 * Detects FROM lines in Dockerfile* and image: values in Compose files
 * (compose.yaml, compose.yml, compose.<name>.yaml and docker-compose*.yml).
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
 * Products whose endoflife.date cycle is the major version alone, so
 * "node:18.20.8-alpine" belongs to cycle "18". Every other image keeps
 * major.minor ("python:3.11.9" is cycle "3.11", "ubuntu:22.04" is "22.04").
 */
const MAJOR_ONLY_CYCLES: ReadonlySet<string> = new Set(['nodejs']);

/** True for the file names Docker Compose reads, plus the docker-compose* variants already supported. */
export function isComposeFile(name: string): boolean {
  if (/^compose(\.[^/]+)?\.ya?ml$/.test(name)) return true;
  return name.startsWith('docker-compose') && (name.endsWith('.yml') || name.endsWith('.yaml'));
}

/**
 * Parses a Docker image reference into (product, cycle).
 * Examples:
 *   "ubuntu:22.04"           → { product: "ubuntu",    cycle: "22.04" }
 *   "node:20-alpine"         → { product: "nodejs",     cycle: "20" }
 *   "node:18.20.8-alpine"    → { product: "nodejs",     cycle: "18" }
 *   "python:3.11-slim"       → { product: "python",     cycle: "3.11" }
 *   "postgres:16"            → { product: "postgresql", cycle: "16" }
 *   "mcr.microsoft.com/dotnet/runtime:8.0" → { product: "dotnet", cycle: "8" }
 *   "scratch"                → null (no EOL concept)
 */
function parseImageRef(ref: string): { product: string; cycle: string } | null {
  // Strip digest
  const withoutDigest = ref.split('@')[0] ?? ref;
  // Separate name and tag. A colon followed by a "/" is a registry port, not a tag.
  const colonIdx = withoutDigest.lastIndexOf(':');
  if (colonIdx === -1) return null; // no tag → can't determine cycle

  const imageName = withoutDigest.slice(0, colonIdx);
  const tag = withoutDigest.slice(colonIdx + 1);

  if (!tag || tag === 'latest' || tag.includes('/')) return null; // 'latest' has no fixed EOL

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

  const cycleParts = rawCycle.split('.');
  let cycle: string;
  if (MAJOR_ONLY_CYCLES.has(product)) cycle = cycleParts[0] ?? rawCycle;
  // For other images keep only major.minor
  else cycle = cycleParts.length >= 3 ? `${cycleParts[0]}.${cycleParts[1]}` : rawCycle;

  return { product, cycle };
}

/**
 * The image of a Dockerfile FROM instruction, skipping flags such as
 * "--platform=$BUILDPLATFORM": FROM [--flag=value ...] <image> [AS <name>].
 */
export function fromImage(line: string): string | null {
  const match = /^\s*FROM\s+([\s\S]*)$/i.exec(line);
  if (!match || match[1] === undefined) return null;
  const tokens = match[1].trim().split(/\s+/);
  const image = tokens.find(token => !token.startsWith('--'));
  return image === undefined || image === '' ? null : image;
}

/**
 * The value of a Compose `image:` key, or null. Accepts plain, single-quoted
 * and double-quoted values, each optionally followed by a YAML comment
 * (" # ..."). A "#" with no whitespace before it is part of a plain value.
 */
export function composeImage(line: string): string | null {
  const match = /^\s*image\s*:(?:\s+([\s\S]*))?$/.exec(line);
  if (match && match[1] === undefined) return null;
  if (!match || match[1] === undefined) return null;
  const rest = match[1];
  let value: string;
  const quote = rest[0];
  if (quote === '"' || quote === "'") {
    const end = rest.indexOf(quote, 1);
    if (end === -1) return null;
    const after = rest.slice(end + 1);
    if (after.trim() !== '' && !/^\s+#/.test(after)) return null;
    value = rest.slice(1, end).trim();
  } else {
    const comment = /(^|\s)#/.exec(rest);
    value = (comment === null ? rest : rest.slice(0, comment.index)).trim();
  }
  return value !== '' && !/\s/.test(value) ? value : null;
}

export async function dockerScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];
  const add = (file: FileEntry, index: number, line: string, image: string | null) => {
    if (image === null || image.toLowerCase() === 'scratch') return;
    const parsed = parseImageRef(image);
    if (!parsed) return;
    const loc: Location = { file: file.path, line: index + 1, raw: line.trim() };
    artifacts.push({ ecosystem: 'docker', product: parsed.product, cycle: parsed.cycle, locations: [loc] });
  };

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';

    // Dockerfile* files
    if (name === 'Dockerfile' || name.startsWith('Dockerfile.')) {
      const lines = DECODER.decode(await file.read()).split('\n');
      lines.forEach((line, i) => add(file, i, line, fromImage(line)));
      continue;
    }

    // Compose files: "    image: node:20-alpine"
    if (isComposeFile(name)) {
      const lines = DECODER.decode(await file.read()).split('\n');
      lines.forEach((line, i) => add(file, i, line, composeImage(line)));
    }
  }

  return artifacts;
}
