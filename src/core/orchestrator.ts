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
import type { ScanResult, ScanSummary, Finding, EolStatus, EolInfo } from './models.js';
import { shouldExclude } from './exclusions.js';
import { isScanTarget } from './scanTargets.js';
import { mapBounded } from './concurrency.js';
import { runAllScanners } from './scanners/index.js';
import { mergeArtifacts } from './merger.js';
import { createEolFetcher } from './eolFetcher.js';
import { lookupAiModel } from './aiModelCalendar.js';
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
  const eligible = allFiles.filter(entry => isScanTarget(entry.path) && !shouldExclude(entry.path, entry.size));
  const opened = await mapBounded(eligible, READ_CONCURRENCY, async (entry): Promise<FileEntry | null> => {
    const bytes = await entry.read();
    if (shouldExclude(entry.path, entry.size, bytes)) return null;
    // Wrap with already-read bytes so scanners don't re-read
    return { path: entry.path, size: entry.size, read: async () => bytes };
  });

  const files = opened.filter((f): f is FileEntry => f !== null);

  // 3. Scan for artifacts
  const rawArtifacts = await runAllScanners(files);

  // 4. Merge by (ecosystem, product, cycle)
  const mergedArtifacts = mergeArtifacts(rawArtifacts);

  // 5. Resolve EOL info, evaluate, and build findings
  const fetchEolInfo = createEolFetcher(httpClient, clock);
  const findings: Finding[] = [];

  for (const artifact of mergedArtifacts) {
    let eolInfo: EolInfo;

    if (PROVIDER_CALENDAR_ECOSYSTEMS.has(artifact.ecosystem)) {
      // Use static AI model calendar; never hits the network. The provider's
      // replacement model is the successor, unless it names the model itself.
      const entry = lookupAiModel(artifact.product, artifact.cycle);
      eolInfo =
        entry === null
          ? { eolDate: null }
          : {
              ...entry,
              ...(entry.latestRelease !== undefined && entry.latestRelease !== artifact.cycle
                ? { successor: entry.latestRelease }
                : {}),
            };
    } else {
      // Use endoflife.date API.
      // For aws-lambda the scanner emits product="aws-lambda" and cycle=raw runtime ID
      // (e.g. "nodejs18.x"), which maps directly to the endoflife.date slug:
      //   GET https://endoflife.date/api/aws-lambda/nodejs18.x.json
      eolInfo = (await fetchEolInfo(artifact.product, artifact.cycle)) ?? { eolDate: null };
    }

    const { status, daysUntilEol } = evaluateEol(eolInfo, clock);
    const migrationPlan = generateMigrationPlan({
      product: artifact.product,
      cycle: artifact.cycle,
      status,
      eolInfo,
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

  return { summary, findings, hookContext };
}
