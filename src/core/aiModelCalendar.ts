/**
 * Obituario – AI Model Provider Calendar
 *
 * Static, manually-curated deprecation data for AI model IDs from providers
 * that do NOT publish an endoflife.date dataset.
 *
 * AWS Lambda runtime EOL dates are intentionally NOT here — they are served
 * by the live endoflife.date API at:
 *   GET https://endoflife.date/api/aws-lambda/{cycle}.json
 * The orchestrator routes ecosystem "aws-lambda" through the HTTP fetcher
 * (product slug "aws-lambda") so dates always come from the authoritative
 * endoflife.date dataset, which is maintained by the community against the
 * AWS runtime policy page:
 *   https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html
 *
 * This calendar covers only providers absent from endoflife.date:
 *   OpenAI    https://platform.openai.com/docs/deprecations
 *   Anthropic https://docs.anthropic.com/en/docs/about-claude/model-deprecations
 *   Google    https://ai.google.dev/gemini-api/docs/models/gemini
 *
 * Rules:
 *   - Dates are taken verbatim from the source pages; never estimated.
 *   - eolDate = null when no retirement date has been announced.
 *   - noEolPlanned = true when the provider explicitly says no deprecation is planned.
 *   - latestRelease = the recommended successor model from the same provider family.
 *   - sourceUrl is mandatory; every entry must cite its source.
 */

import type { EolInfo } from './models.js';

export interface CalendarEntry extends EolInfo {
  sourceUrl: string;
}

/**
 * Keyed by "<provider-slug>/<model-id>".
 * aiModelScanner emits product = provider slug, cycle = full model ID,
 * so the lookup key is `${product}/${cycle}`.
 */
export const AI_MODEL_CALENDAR: Record<string, CalendarEntry> = {

  // ── OpenAI ──────────────────────────────────────────────────────────────
  // Source: https://platform.openai.com/docs/deprecations

  'openai/text-davinci-003': {
    eolDate: '2024-01-04',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/text-davinci-002': {
    eolDate: '2024-01-04',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/text-curie-001': {
    eolDate: '2024-01-04',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/text-babbage-001': {
    eolDate: '2024-01-04',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/text-ada-001': {
    eolDate: '2024-01-04',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/code-davinci-002': {
    eolDate: '2023-03-23',
    latestRelease: 'gpt-4',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-3.5-turbo-0301': {
    eolDate: '2024-06-13',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-3.5-turbo-0613': {
    eolDate: '2024-09-13',
    latestRelease: 'gpt-3.5-turbo',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-4-0314': {
    eolDate: '2024-06-13',
    latestRelease: 'gpt-4o',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-4-0613': {
    // No retirement date announced as of calendar authoring date
    eolDate: null,
    latestRelease: 'gpt-4o',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-4o': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'gpt-4o',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/gpt-4o-mini': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'gpt-4o-mini',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/o1': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'o1',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },
  'openai/o1-mini': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'o1-mini',
    sourceUrl: 'https://platform.openai.com/docs/deprecations',
  },

  // ── Anthropic ────────────────────────────────────────────────────────────
  // Source: https://docs.anthropic.com/en/docs/about-claude/model-deprecations

  'anthropic/claude-instant-1.2': {
    eolDate: '2024-11-06',
    latestRelease: 'claude-3-haiku-20240307',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },
  'anthropic/claude-2.0': {
    eolDate: '2025-03-04',
    latestRelease: 'claude-3-5-sonnet-20241022',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },
  'anthropic/claude-2.1': {
    eolDate: '2025-03-04',
    latestRelease: 'claude-3-5-sonnet-20241022',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },
  'anthropic/claude-3-haiku-20240307': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'claude-3-5-haiku-20241022',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },
  'anthropic/claude-3-5-sonnet-20241022': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'claude-3-5-sonnet-20241022',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },
  'anthropic/claude-3-5-haiku-20241022': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'claude-3-5-haiku-20241022',
    sourceUrl: 'https://docs.anthropic.com/en/docs/about-claude/model-deprecations',
  },

  // ── Google Gemini ─────────────────────────────────────────────────────────
  // Source: https://ai.google.dev/gemini-api/docs/models/gemini

  'google-gemini/gemini-2.0-flash': {
    // Announced deprecation date: 2026-06-01
    eolDate: '2026-06-01',
    latestRelease: 'gemini-2.5-flash',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
  },
  'google-gemini/gemini-1.0-pro': {
    eolDate: '2025-02-15',
    latestRelease: 'gemini-1.5-pro',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
  },
  'google-gemini/gemini-1.5-pro': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'gemini-1.5-pro',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
  },
  'google-gemini/gemini-1.5-flash': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'gemini-1.5-flash',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
  },
  'google-gemini/gemini-2.5-flash': {
    eolDate: null,
    noEolPlanned: true,
    latestRelease: 'gemini-2.5-flash',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models/gemini',
  },
};

/**
 * Looks up a model entry by provider slug and model ID.
 * Returns null when the model is not in the calendar → evaluator returns 'unknown'.
 * AWS Lambda runtimes are intentionally absent; they go through eolFetcher instead.
 */
export function lookupAiModel(product: string, cycle: string): CalendarEntry | null {
  return AI_MODEL_CALENDAR[`${product}/${cycle}`] ?? null;
}
