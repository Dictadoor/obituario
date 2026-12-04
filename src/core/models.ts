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
  | 'ai-model'
  | 'php'
  /** Database servers named as project requirements (MySQL, MariaDB). */
  | 'database'
  /** npm packages resolved in package-lock.json. */
  | 'npm';

/**
 * What a location says about the version, when it is not a declared version.
 *   requirement  a constraint the project accepts, such as composer.json require.php
 *   platform     Composer's config.platform: the version Composer resolves dependencies for
 *   documented   a clearly labelled requirement in a README
 *   lockfile     the version a lockfile resolved and installs (package-lock.json)
 * Absent: a declared version (a version file, an image tag, a runtime ID).
 */
export type EvidenceKind = 'requirement' | 'platform' | 'documented' | 'lockfile';

/** A single file + line occurrence of a detected artifact. */
export interface Location {
  /** Relative path from the repo root. */
  file: string;
  /** 1-based line number. */
  line: number;
  /** The raw matched text snippet from the file. */
  raw: string;
  /** Kind of evidence; absent for a declared version. */
  evidence?: EvidenceKind;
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
 * A version constraint that admits more than one release cycle, such as
 * ">=8.0" or "5.7+". It states what the project accepts, not what it runs, so
 * it is reported with its evidence and never evaluated for end of life.
 */
export interface Requirement {
  ecosystem: Ecosystem;
  /** endoflife.date slug of the product, e.g. "php", "mysql". */
  product: string;
  /** The constraint in canonical spelling, e.g. ">=8.0" ("5.7+" becomes ">=5.7"). */
  constraint: string;
  /**
   * True when the wording could not be read with certainty ("PHP 8.0+, 8.2 recommended"):
   * `constraint` is then the source text as written. Never evaluated either way.
   */
  asWritten?: true;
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
  /**
   * Support classified by the project's own published policy, for products that
   * publish rules but no dates (Vite). Status follows the tier; there is no countdown.
   */
  supportPolicy?: SupportPolicy;
}

/**
 * Where a release line stands under a published support policy:
 *   regular      regular patches (Vite: the current minor)
 *   important    important fixes and security patches
 *   security     security patches only
 *   unsupported  no longer supported; users should upgrade
 */
export type SupportTier = 'regular' | 'important' | 'security' | 'unsupported';

export interface SupportPolicy {
  tier: SupportTier;
  /** The release line the version belongs to, e.g. "7.3". */
  line: string;
  /** Who publishes the policy, for wording: "Vite". */
  publisher: string;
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
  /** Constraints that admit several release cycles; never evaluated. */
  requirements: Requirement[];
  /**
   * Resolved packages with no reliable lifecycle source (npm direct dependencies other
   * than those with a published policy). Never evaluated and never in the tally.
   */
  supportUnconfirmed: Artifact[];
  /** Compact JSON ≤ 512 chars for IDE PostFileSave hook context. */
  hookContext: string;
}
