/**
 * Obituario – Artifact Merger
 * Groups artifacts by (ecosystem, product, cycle) and de-duplicates locations.
 */

import type { Artifact, Location } from './models.js';

function locationKey(loc: Location): string {
  return `${loc.file}:${loc.line}`;
}

function artifactKey(a: Artifact): string {
  return `${a.ecosystem}::${a.product}::${a.cycle}`;
}

/**
 * Merges an array of artifacts so that every unique (ecosystem, product, cycle)
 * combination appears exactly once, with all locations collected.
 * Duplicate (file, line) pairs within the same group are removed.
 */
export function mergeArtifacts(artifacts: Artifact[]): Artifact[] {
  const groups = new Map<string, Artifact>();

  for (const artifact of artifacts) {
    const key = artifactKey(artifact);
    const existing = groups.get(key);

    if (existing === undefined) {
      // Clone so we don't mutate the input
      groups.set(key, {
        ecosystem: artifact.ecosystem,
        product: artifact.product,
        cycle: artifact.cycle,
        locations: [...artifact.locations],
      });
    } else {
      // Append only new (file, line) pairs
      const seen = new Set(existing.locations.map(locationKey));
      for (const loc of artifact.locations) {
        if (!seen.has(locationKey(loc))) {
          existing.locations.push(loc);
          seen.add(locationKey(loc));
        }
      }
    }
  }

  return Array.from(groups.values());
}
