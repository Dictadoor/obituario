/**
 * Obituario – Artifact Merger
 * Groups artifacts by (ecosystem, product, cycle) and de-duplicates locations.
 */

import type { Artifact, Location, Requirement } from './models.js';
import { constraintKey } from './versionConstraint.js';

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

/**
 * Merges requirements that state the same constraint for the same product,
 * however it was spelled (">=5.7" in composer.json, "5.7+" in a README), so
 * equivalent evidence is one entry with every location. Duplicate (file, line)
 * pairs are removed, as for artifacts.
 */
export function mergeRequirements(requirements: Requirement[]): Requirement[] {
  const groups = new Map<string, Requirement>();
  for (const requirement of requirements) {
    // Wording kept as written never merges with a constraint that was read.
    const written = requirement.asWritten === true ? 'written' : 'read';
    const key = `${requirement.ecosystem}::${requirement.product}::${written}::${constraintKey(requirement.constraint)}`;
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { ...requirement, locations: [...requirement.locations] });
      continue;
    }
    const seen = new Set(existing.locations.map(locationKey));
    for (const loc of requirement.locations) {
      if (!seen.has(locationKey(loc))) {
        existing.locations.push(loc);
        seen.add(locationKey(loc));
      }
    }
  }
  return Array.from(groups.values());
}