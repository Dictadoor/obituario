/**
 * Obituario – EOL Evaluator
 * Maps (EolInfo, Clock) → (EolStatus, daysUntilEol).
 * Thresholds are named constants, never magic numbers.
 *
 * Three-way distinction in EolInfo:
 *   noEolPlanned = true          → alive  (provider explicitly says no EOL)
 *   eolDate = ISO string         → compute from date
 *   eolDate = null, no noEolPlanned → unknown (data absent)
 */

import type { Clock } from './ports.js';
import type { EolInfo, EolStatus } from './models.js';

/** An artifact becomes "critical" when EOL is this many days away or fewer. */
export const CRITICAL_THRESHOLD_DAYS = 90;

/** An artifact becomes "endangered" when EOL is this many days away or fewer. */
export const ENDANGERED_THRESHOLD_DAYS = 365;

export interface EolEvaluation {
  status: EolStatus;
  /** Positive = days remaining; negative = days since EOL; null = unknown. */
  daysUntilEol: number | null;
}

/**
 * Evaluates the EOL status of a single artifact.
 *
 * @param eolInfo  EOL data from endoflife.date or provider calendar.
 * @param clock    Injected clock; use a fixed date in tests.
 */
export function evaluateEol(eolInfo: EolInfo, clock: Clock): EolEvaluation {
  // A published support policy without dates (Vite): the tier decides, never a countdown.
  if (eolInfo.supportPolicy !== undefined) {
    return { status: eolInfo.supportPolicy.tier === 'unsupported' ? 'dead' : 'alive', daysUntilEol: null };
  }

  // Provider explicitly says no EOL planned → alive with no countdown
  if (eolInfo.noEolPlanned === true) {
    return { status: 'alive', daysUntilEol: null };
  }

  // EOL confirmed but exact date absent (endoflife.date eol:true) → dead, days unknown
  if (eolInfo.deadWithUnknownDate === true) {
    return { status: 'dead', daysUntilEol: null };
  }

  if (eolInfo.eolDate === null) {
    return { status: 'unknown', daysUntilEol: null };
  }

  const today = clock.now();
  // Normalize to midnight UTC for consistent day arithmetic
  const todayMs = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );

  const eolMs = Date.parse(eolInfo.eolDate);
  if (isNaN(eolMs)) {
    return { status: 'unknown', daysUntilEol: null };
  }

  const diffMs = eolMs - todayMs;
  const daysUntilEol = Math.round(diffMs / 86_400_000);

  let status: EolStatus;
  if (daysUntilEol < 0) {
    status = 'dead';
  } else if (daysUntilEol <= CRITICAL_THRESHOLD_DAYS) {
    status = 'critical';
  } else if (daysUntilEol <= ENDANGERED_THRESHOLD_DAYS) {
    status = 'endangered';
  } else {
    status = 'alive';
  }

  return { status, daysUntilEol };
}
