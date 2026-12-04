/**
 * AI model ID scanner.
 * Detects provider-documented model IDs from source files and config.
 * Providers: OpenAI, Anthropic, Google Gemini.
 *
 * Product slug conventions:
 *   "openai"        → matched against AI_MODEL_CALENDAR as "openai/<modelId>"
 *   "anthropic"     → "anthropic/<modelId>"
 *   "google-gemini" → "google-gemini/<modelId>"
 *
 * Note: AWS Lambda runtimes are intentionally NOT matched here — they are
 * detected by lambdaScanner with product="aws-lambda" and looked up via
 * the same AI_MODEL_CALENDAR. Amazon Bedrock model IDs (vendor-prefixed
 * strings like "anthropic.claude-3...") are detected separately below.
 *
 * Cycle = the full model ID string (e.g. "text-davinci-003", "claude-instant-1.2").
 * EOL info is resolved at orchestrator time via lookupAiModel().
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';

const DECODER = new TextDecoder();

/** Source file extensions to scan for model ID strings. */
export const SCANNABLE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.cs',
  '.json', '.yaml', '.yml', '.toml', '.env',
]);

interface ModelPattern {
  /** /g regex; group 1 captures the full model ID. */
  pattern: RegExp;
  /** Provider slug, matches AI_MODEL_CALENDAR key prefix. */
  product: string;
}

const MODEL_PATTERNS: ModelPattern[] = [
  // OpenAI – versioned and legacy model IDs
  // Matches: gpt-4o, gpt-4o-mini, gpt-4-turbo, gpt-4-0613, gpt-3.5-turbo,
  //          gpt-3.5-turbo-0613, text-davinci-003, o1, o1-mini, o3-mini
  {
    pattern: /["'`]((?:gpt-4o?|gpt-3\.5-turbo|o[13])(?:-[a-z0-9]+)*(?:-\d{8})?|text-(?:davinci|curie|babbage|ada)-\d+|code-davinci-\d+)["'`]/g,
    product: 'openai',
  },

  // Anthropic Claude – direct API model IDs
  // Matches: claude-instant-1.2, claude-2.0, claude-3-haiku-20240307, etc.
  {
    pattern: /["'`](claude-(?:instant-\d+\.\d+|\d+(?:\.\d+)?(?:-[a-z]+-\d{8})?|3-\d-[a-z]+-\d{8}|3-[a-z]+-\d{8}))["'`]/g,
    product: 'anthropic',
  },

  // Google Gemini – direct API model IDs
  // Matches: gemini-1.0-pro, gemini-1.5-flash, gemini-2.0-flash, gemini-2.5-flash
  {
    pattern: /["'`](gemini-\d+\.\d+-(?:pro|flash|ultra)(?:-[a-z0-9]+)*)["'`]/g,
    product: 'google-gemini',
  },

  // Amazon Bedrock – cross-provider model ARN strings
  // e.g. "anthropic.claude-3-sonnet-20240229-v1:0"
  // Product "amazon-bedrock"; not in AI_MODEL_CALENDAR → evaluates as unknown
  {
    pattern: /["'`]((?:anthropic|amazon|meta|mistral|cohere|ai21)\.[a-z0-9-.:]+)["'`]/g,
    product: 'amazon-bedrock',
  },
];

/** npm lockfiles list package names and versions, never model IDs in use. */
const LOCKFILES: ReadonlySet<string> = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

function fileIsCandidate(path: string): boolean {
  if (LOCKFILES.has(path.slice(path.lastIndexOf('/') + 1))) return false;
  const dotIdx = path.lastIndexOf('.');
  if (dotIdx === -1) return false;
  return SCANNABLE_EXTENSIONS.has(path.slice(dotIdx));
}

export async function aiModelScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    if (!fileIsCandidate(file.path)) continue;

    const text = DECODER.decode(await file.read());
    const lines = text.split(/\r?\n/);

    for (const mp of MODEL_PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // Reset lastIndex before each line (pattern has /g flag)
        mp.pattern.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = mp.pattern.exec(line)) !== null) {
          const modelId = match[1];
          if (!modelId) continue;

          const loc: Location = { file: file.path, line: i + 1, raw: line.trim() };
          artifacts.push({
            ecosystem: 'ai-model',
            product: mp.product,
            cycle: modelId,
            locations: [loc],
          });
        }
      }
    }
  }

  return artifacts;
}
