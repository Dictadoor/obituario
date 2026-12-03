/**
 * Obituario – Domain Models
 * Pure types: no runtime dependencies.
 */

export type EolStatus = 'dead' | 'critical' | 'endangered' | 'alive' | 'unknown';

export type Ecosystem =
  | 'nodejs'
  | 'python'
  | 'go'
  | 'ruby'
  | 'dotnet'
  | 'docker'
  | 'github-actions'
  | 'aws-lambda'
  | 'ai-model';

/** A single file + line occurrence of a detected artifact. */
export interface Location {
  /** Relative path from the repo root. */
  file: string;
  /** 1-based line number. */
  line: number;
  /** The raw matched text snippet from the file. */
  raw: string;
}

/** A detected runtime/toolchain artifact with all its source locations. */
export interface Artifact {
  ecosystem: Ecosystem;
  /**
   * endoflife.date slug or provider-calendar key used for EOL lookup.
   * Examples: "nodejs", "python", "ubuntu", "aws-lambda/nodejs20.x",
   *           "openai/text-davinci-003".
   */
  product: string;
  /** Release cycle, e.g. "20", "3.11", "20.04". */
  cycle: string;
  locations: Location[];
}

/**
 * EOL information from endoflife.date or an official provider calendar.
 *
 * Three-way distinction:
 *   eolDate = ISO string   → known date
 *   eolDate = null + alive  → provider confirmed no EOL (eol:false)
 *   eolDate = null + !alive → data absent (unknown)
 */
export interface EolInfo {
  /** ISO-8601 date string, or null when not available or not applicable. */
  eolDate: string | null;
  /**
   * ISO-8601 date on which active support (non-security-only maintenance) ends,
   * when the provider distinguishes active-support from security-only periods.
   * Present for endoflife.date products that carry a `support` field (e.g. aws-lambda).
   */
  supportDate?: string | null;
  /**
   * endoflife.date `extendedSupport` when it is a date: the end of extended,
   * often paid, coverage after `eolDate` (for Ubuntu, Expanded Security
   * Maintenance through Ubuntu Pro). Informational only: status and the
   * countdown always follow `eolDate`.
   */
  extendedSupportDate?: string;
  /**
   * When true the provider explicitly states no EOL is planned.
   * Distinct from eolDate being absent (unknown).
   */
  noEolPlanned?: boolean;
  /**
   * When true the product is known to be end-of-life but the exact date was
   * not recorded by endoflife.date (eol:true in the API response).
   * Distinct from noEolPlanned and from eolDate being absent (unknown).
   */
  deadWithUnknownDate?: boolean;
  lts?: boolean;
  /**
   * endoflife.date: newest patch of the declared cycle. Provider calendar: the
   * provider's replacement model. Informational only; never used as a migration target.
   */
  latestRelease?: string;
  /**
   * A still-supported cycle to migrate to, chosen from the same product (and the
   * same language family for AWS Lambda). Absent when none is known.
   */
  successor?: string;
  /** URL of the authoritative deprecation / EOL calendar page. */
  sourceUrl?: string;
}

/** A merged artifact with its evaluated EOL status and migration plan. */
export interface Finding {
  artifact: Artifact;
  eolInfo: EolInfo;
  status: EolStatus;
  /** Positive = days remaining; negative = days past EOL; null = unknown. */
  daysUntilEol: number | null;
  /** EARS-formatted Markdown migration guidance. */
  migrationPlan: string;
}

/** Aggregate counts for a completed scan. */
export interface ScanSummary {
  /** ISO-8601 UTC timestamp of when the scan ran. */
  scannedAt: string;
  totalArtifacts: number;
  byStatus: Record<EolStatus, number>;
}

/** The complete output of one scan run. */
export interface ScanResult {
  summary: ScanSummary;
  findings: Finding[];
  /** Compact JSON ≤ 512 chars for IDE PostFileSave hook context. */
  hookContext: string;
}
