/**
 * Obituario – lifecycle lookup for one (product, cycle).
 *
 * Shared by the orchestrator (every scanned declaration), the MCP `check_eol`
 * tool and the save hook, so all three resolve data the same way:
 *   - AI model providers come from the static provider calendar (aiModelCalendar.ts),
 *     with the provider's replacement model as the successor;
 *   - everything else comes from endoflife.date through the injected fetcher.
 * Missing data is { eolDate: null }, which evaluates to unknown. Nothing is invented.
 */

import { lookupAiModel } from './aiModelCalendar.js';
import type { EolFetcher } from './eolFetcher.js';
import { evaluateEol } from './evaluator.js';
import { generateMigrationPlan } from './migrationPlan.js';
import type { EolInfo, EolStatus } from './models.js';
import type { Clock } from './ports.js';

/** Product slugs the AI model scanner emits; their dates live in the provider calendar. */
export const AI_MODEL_PROVIDERS: ReadonlySet<string> = new Set(['openai', 'anthropic', 'google-gemini', 'amazon-bedrock']);

/** Resolves lifecycle data. `fromCalendar` selects the provider calendar instead of endoflife.date. */
export async function resolveEolInfo(
  product: string,
  cycle: string,
  fromCalendar: boolean,
  fetchEolInfo: EolFetcher,
): Promise<EolInfo> {
  if (fromCalendar) {
    const entry = lookupAiModel(product, cycle);
    if (entry === null) return { eolDate: null };
    return {
      ...entry,
      ...(entry.latestRelease !== undefined && entry.latestRelease !== cycle ? { successor: entry.latestRelease } : {}),
    };
  }
  return (await fetchEolInfo(product, cycle)) ?? { eolDate: null };
}

export interface LifecycleVerdict {
  product: string;
  cycle: string;
  eolInfo: EolInfo;
  status: EolStatus;
  daysUntilEol: number | null;
  migrationPlan: string;
}

/** Looks up and evaluates one product cycle, as `check_eol` and the save hook need. */
export async function lookupLifecycle(
  product: string,
  cycle: string,
  fetchEolInfo: EolFetcher,
  clock: Clock,
): Promise<LifecycleVerdict> {
  const aiModel = AI_MODEL_PROVIDERS.has(product);
  const eolInfo = await resolveEolInfo(product, cycle, aiModel, fetchEolInfo);
  const { status, daysUntilEol } = evaluateEol(eolInfo, clock);
  const migrationPlan = generateMigrationPlan({
    product, cycle, status, eolInfo, daysUntilEol, ...(aiModel ? { ecosystem: 'ai-model' as const } : {}),
  });
  return { product, cycle, eolInfo, status, daysUntilEol, migrationPlan };
}
