/**
 * Obituario – supported successor selection for migration plans.
 *
 * Input is the endoflife.date cycle list for one product
 * (GET https://endoflife.date/api/{product}.json). The successor is a cycle that:
 *   - is not the declared cycle and was released after it (when dates are known),
 *   - is already released and has not reached end of life on `today`,
 *   - for AWS Lambda, belongs to the same language family ("nodejs20.x" stays in
 *     "nodejs") and has not passed its AWS deprecation date (`support`), because a
 *     deprecated Lambda runtime no longer receives security patches.
 * LTS cycles that are already LTS on `today` are preferred, then the newest.
 *
 * It never returns the newest patch of the declared cycle: that cycle is excluded
 * by construction, so a retired cycle is never offered as its own successor.
 */

interface CycleRow {
  cycle: string;
  releaseDate?: unknown;
  eol?: unknown;
  lts?: unknown;
  support?: unknown;
}

function isRow(value: unknown): value is CycleRow {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { cycle?: unknown }).cycle === 'string'
  );
}

function dateOf(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Leading letters of a runtime id: "nodejs20.x" → "nodejs", "provided.al2" → "provided". */
function family(cycle: string): string {
  return /^[a-z]+/i.exec(cycle)?.[0]?.toLowerCase() ?? '';
}

function isSupportedOn(row: CycleRow, today: string, requireActiveSupport: boolean): boolean {
  const released = dateOf(row.releaseDate);
  if (released !== null && released > today) return false;
  const eol = dateOf(row.eol);
  const eolOk = row.eol === false || (eol !== null && eol > today);
  if (!eolOk) return false;
  if (requireActiveSupport) {
    const support = dateOf(row.support);
    if (support !== null && support <= today) return false;
  }
  return true;
}

function isLtsOn(row: CycleRow, today: string): boolean {
  if (row.lts === true) return true;
  const since = dateOf(row.lts);
  return since !== null && since <= today;
}

/**
 * Returns the recommended supported cycle to migrate to, or null when none is known.
 * @param list   Parsed endoflife.date product list (anything else yields null).
 * @param today  ISO date (YYYY-MM-DD) used for every comparison.
 */
export function pickSuccessor(list: unknown, product: string, cycle: string, today: string): string | null {
  if (!Array.isArray(list)) return null;
  const rows = list.filter(isRow);
  const current = rows.find(row => row.cycle === cycle);
  const currentRelease = current === undefined ? null : dateOf(current.releaseDate);
  const isLambda = product === 'aws-lambda';
  const requiredFamily = isLambda ? family(cycle) : null;

  const candidates = rows.filter(row => {
    if (row.cycle === cycle) return false;
    if (requiredFamily !== null && family(row.cycle) !== requiredFamily) return false;
    if (!isSupportedOn(row, today, isLambda)) return false;
    if (currentRelease !== null) {
      const released = dateOf(row.releaseDate);
      if (released === null || released <= currentRelease) return false;
    }
    return true;
  });
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const ra = dateOf(a.releaseDate) ?? '';
    const rb = dateOf(b.releaseDate) ?? '';
    return ra < rb ? 1 : ra > rb ? -1 : 0;
  });
  const lts = candidates.find(row => isLtsOn(row, today));
  return (lts ?? candidates[0])?.cycle ?? null;
}
