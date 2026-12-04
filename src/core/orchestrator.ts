/**
 * Obituario – Orchestrator
 * Wires file reading → exclusion → scanning → merging → EOL lookup →
 * evaluation → migration plan → hook context → ScanResult.
 *
 * EOL resolution priority:
 *   1. Static AI model calendar (aiModelCalendar.ts) — for ecosystem 'ai-model'
 *      (OpenAI, Anthropic, Google Gemini), which are not on endoflife.date.
 *   2. endoflife.date HTTP API — for all other ecosystems including 'aws-lambda'
 *      (product slug "aws-lambda", e.g. GET /api/aws-lambda/nodejs18.x.json).
 *
 * All I/O is injected; this module has no side effects of its own.
 */

import type { Clock, FileEntry, FileReader, HttpClient } from './ports.js';
import type { Artifact, ScanResult, ScanSummary, Finding, EolStatus, Requirement } from './models.js';
import { shouldExclude } from './exclusions.js';
import { scanTargetFilter } from './scanTargets.js';
import { mapBounded } from './concurrency.js';
import { runAllScanners } from './scanners/index.js';
import { mergeArtifacts, mergeRequirements } from './merger.js';
import { isRequirement } from './versionConstraint.js';
import { createNpmPolicyFetcher, hasNpmPolicy } from './npmPolicy.js';
import { createEolFetcher } from './eolFetcher.js';
import { resolveEolInfo } from './lifecycle.js';
import { evaluateEol } from './evaluator.js';
import { generateMigrationPlan } from './migrationPlan.js';
import { buildHookContext } from './hookContext.js';

export interface OrchestratorDeps {
  fileReader: FileReader;
  httpClient: HttpClient;
  clock: Clock;
}

const ZERO_COUNTS: Record<EolStatus, number> = {
  dead: 0,
  critical: 0,
  endangered: 0,
  alive: 0,
  unknown: 0,
};

/** Maximum files read at once. */
const READ_CONCURRENCY = 16;

/** Ecosystems whose EOL data comes from the static AI model calendar, not endoflife.date. */
const PROVIDER_CALENDAR_ECOSYSTEMS = new Set(['ai-model']);

/**
 * Runs a full scan and returns a ScanResult.
 * Never throws for individual file/EOL failures — errors are silently skipped
 * so the scan always produces a complete (possibly partial) result.
 */
export async function scanRepo(deps: OrchestratorDeps): Promise<ScanResult> {
  const { fileReader, httpClient, clock } = deps;

  // 1. List all files
  const allFiles = await fileReader.list();

  // 2. Open only files some scanner can read (isScanTarget is a tested superset of
  //    what the scanners accept) and that pass path and size exclusions. Reads run
  //    with bounded concurrency so a large local folder cannot exhaust file handles.
  const isTarget = scanTargetFilter(allFiles.map(entry => entry.path));
  const eligible = allFiles.filter(entry => isTarget(entry.path) && !shouldExclude(entry.path, entry.size));
  const opened = await mapBounded(eligible, READ_CONCURRENCY, async (entry): Promise<FileEntry | null> => {
    const bytes = await entry.read();
    if (shouldExclude(entry.path, entry.size, bytes)) return null;
    // Wrap with already-read bytes so scanners don't re-read
    return { path: entry.path, size: entry.size, read: async () => bytes };
  });

  const files = opened.filter((f): f is FileEntry => f !== null);

  // 3. Scan. A constraint that admits one release cycle is an artifact; one that
  //    admits several (">=8.0", "5.7+") is a requirement and is never evaluated.
  const evidence = await runAllScanners(files);
  const rawArtifacts: Artifact[] = [];
  const rawRequirements: Requirement[] = [];
  for (const item of evidence) {
    if (isRequirement(item)) rawRequirements.push(item);
    else rawArtifacts.push(item);
  }

  // 4. Merge equivalent evidence: artifacts by (ecosystem, product, cycle),
  //    requirements by (ecosystem, product, constraint).
  const mergedArtifacts = mergeArtifacts(rawArtifacts);
  // Stable order whatever order the reader listed files in: by product, then constraint.
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const requirements = mergeRequirements(rawRequirements).sort(
    (a, b) => byText(a.product, b.product) || byText(a.constraint, b.constraint),
  );

  // 5. Resolve EOL info, evaluate, and build findings
  const fetchEolInfo = createEolFetcher(httpClient, clock);
  const npmPolicy = createNpmPolicyFetcher(httpClient);
  const findings: Finding[] = [];
  // npm packages without a published support policy are listed, never looked up or counted.
  const supportUnconfirmed: Artifact[] = mergedArtifacts
    .filter(a => a.ecosystem === 'npm' && !hasNpmPolicy(a.product))
    .sort((a, b) => byText(a.product, b.product) || byText(a.cycle, b.cycle));

  for (const artifact of mergedArtifacts) {
    if (artifact.ecosystem === 'npm' && !hasNpmPolicy(artifact.product)) continue;
    // AI models use the static provider calendar (no network). Everything else uses
    // endoflife.date; for aws-lambda the cycle is the raw runtime ID, e.g.
    //   GET https://endoflife.date/api/aws-lambda/nodejs18.x.json
    // npm packages with a policy (Vite) are classified by it, from their published releases.
    const eolInfo = artifact.ecosystem === 'npm'
      ? await npmPolicy(artifact.product, artifact.cycle)
      : await resolveEolInfo(
          artifact.product,
          artifact.cycle,
          PROVIDER_CALENDAR_ECOSYSTEMS.has(artifact.ecosystem),
          fetchEolInfo,
        );

    const { status, daysUntilEol } = evaluateEol(eolInfo, clock);
    const migrationPlan = generateMigrationPlan({
      product: artifact.product,
      cycle: artifact.cycle,
      status,
      eolInfo,
      daysUntilEol,
      ecosystem: artifact.ecosystem,
    });

    findings.push({ artifact, eolInfo, status, daysUntilEol, migrationPlan });
  }

  // 6. Build summary
  const byStatus = { ...ZERO_COUNTS };
  for (const f of findings) {
    byStatus[f.status]++;
  }

  const summary: ScanSummary = {
    scannedAt: clock.now().toISOString(),
    totalArtifacts: findings.length,
    byStatus,
  };

  // 7. Build hook context
  const hookContext = buildHookContext(findings);

  return { summary, findings, requirements, supportUnconfirmed, hookContext };
}
