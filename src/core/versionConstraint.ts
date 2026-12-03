/**
 * Obituario – version constraints.
 *
 * A requirement such as ">=8.0", "5.7+" or "^7.4 || ^8.0" states what a project
 * accepts, not what it runs. Treating its minimum as the installed version
 * would report a project as out of support when it may run a current release.
 *
 * `singleCycle` therefore answers one narrow question: does the constraint
 * admit exactly one release cycle of the product? Only then may the lifecycle
 * lookup run. Anything else stays a requirement, shown with its evidence and
 * never evaluated. When the syntax is unclear the answer is null: missing a
 * countdown is safer than inventing one.
 *
 * Pure functions, no I/O.
 */

import type { Artifact, Ecosystem, Location, Requirement } from './models.js';

/** How endoflife.date names a product's release cycles. */
export type CycleScheme = 'major' | 'major.minor';

/** Products whose cycle is the major version alone. Everything else uses major.minor. */
const MAJOR_CYCLE_PRODUCTS: ReadonlySet<string> = new Set(['nodejs']);

export function cycleSchemeFor(product: string): CycleScheme {
  return MAJOR_CYCLE_PRODUCTS.has(product) ? 'major' : 'major.minor';
}

/** A version as numbers; Infinity marks "every later value" in a bound. */
type Version = readonly [number, number, number];

interface Bounds {
  /** Inclusive lower bound. */
  lo: Version | null;
  /** Upper bound; `hiInclusive` says whether it is included. */
  hi: Version | null;
  hiInclusive: boolean;
}

const COMPARATOR = /^(\^|~=|~|===|==|=|>=|<=|>|<|!=)?v?(\d+(?:\.(?:\d+|[xX*])){0,2})(?:[-+@][0-9A-Za-z.-]*)?$/;

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] as number) - (b[i] as number);
    if (d !== 0) return d;
  }
  return 0;
}

/** "8.1" → numbers [8, 1] plus whether a wildcard component ("8.1.*") followed. */
function parts(version: string): { nums: number[]; wildcard: boolean } {
  const nums: number[] = [];
  let wildcard = false;
  for (const piece of version.split('.')) {
    if (/^[xX*]$/.test(piece)) {
      wildcard = true;
      break;
    }
    nums.push(Number(piece));
  }
  return { nums, wildcard };
}

const pad = (nums: readonly number[]): Version => [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];

/** The exclusive upper bound after the given prefix: [8, 1] → 8.2.0, [8] → 9.0.0. */
function nextAfter(nums: readonly number[]): Version {
  const bumped = [...nums];
  const last = bumped.length - 1;
  bumped[last] = (bumped[last] as number) + 1;
  return pad(bumped);
}

/** Bounds of one comparator, or null when its syntax is not understood. */
function comparatorBounds(token: string): Bounds | null {
  const match = COMPARATOR.exec(token);
  if (match === null || match[2] === undefined) return null;
  const op = match[1] ?? '';
  const { nums, wildcard } = parts(match[2]);
  if (nums.length === 0) return null;
  const v = pad(nums);
  switch (op) {
    case '>=':
    case '>':
      // ">8.0" admits 8.0.1, which is still cycle 8.0, so both start at v.
      return { lo: v, hi: null, hiInclusive: false };
    case '<':
      return { lo: null, hi: v, hiInclusive: false };
    case '<=':
      return wildcard || nums.length < 3
        ? { lo: null, hi: nextAfter(nums), hiInclusive: false }
        : { lo: null, hi: v, hiInclusive: true };
    case '!=':
      // An exclusion can only narrow a range; it never widens it.
      return { lo: null, hi: null, hiInclusive: false };
    case '^': {
      // Caret: same leftmost non-zero component.
      const significant = nums.findIndex(n => n !== 0);
      const keep = significant === -1 ? nums.length : significant + 1;
      return { lo: v, hi: nextAfter(nums.slice(0, keep)), hiInclusive: false };
    }
    case '~':
    case '~=':
      // Composer "~8.1" and PEP 440 "~=3.11" allow every later minor (<9, <4), while
      // npm "~8.1" stops at 8.2. With three components all agree: "~8.1.2" is <8.2.
      // Two components are read the wider way, so a cycle is never claimed in error.
      if (nums.length >= 3) return { lo: v, hi: nextAfter(nums.slice(0, 2)), hiInclusive: false };
      if (op === '~=' && nums.length < 2) return null;
      return { lo: v, hi: nextAfter(nums.slice(0, 1)), hiInclusive: false };
    default:
      // A bare, "=" or "==" version. Missing components are a wildcard, so "8" is
      // every 8.x release and "8.1" every 8.1.x release.
      if (wildcard || nums.length < 3) return { lo: v, hi: nextAfter(nums), hiInclusive: false };
      return { lo: v, hi: v, hiInclusive: true };
  }
}

function cycleOf(v: Version, scheme: CycleScheme): string {
  return scheme === 'major' ? `${v[0]}` : `${v[0]}.${v[1]}`;
}

/** The greatest version still admitted below an exclusive bound. */
function justBelow(hi: Version): Version {
  if (hi[2] > 0) return [hi[0], hi[1], hi[2] - 1];
  if (hi[1] > 0) return [hi[0], hi[1] - 1, Infinity];
  return [hi[0] - 1, Infinity, Infinity];
}

/** The single cycle one alternative ("a b c", AND-ed) admits, or null. */
function alternativeCycle(alternative: string, scheme: CycleScheme): string | null {
  const tokens = alternative.split(/[\s,]+/).filter(t => t !== '');
  if (tokens.length === 0) return null;
  let lo: Version | null = null;
  let hi: Version | null = null;
  let hiInclusive = false;
  for (const token of tokens) {
    const b = comparatorBounds(token);
    if (b === null) return null;
    if (b.lo !== null && (lo === null || compare(b.lo, lo) > 0)) lo = b.lo;
    if (b.hi !== null && (hi === null || compare(b.hi, hi) < 0 || (compare(b.hi, hi) === 0 && !b.hiInclusive))) {
      hi = b.hi;
      hiInclusive = b.hiInclusive;
    }
  }
  if (lo === null || hi === null) return null;
  const top = hiInclusive ? hi : justBelow(hi);
  if (compare(top, lo) < 0) return null;
  const first = cycleOf(lo, scheme);
  const last = cycleOf(top, scheme);
  return first === last && !first.includes('Infinity') ? first : null;
}

/**
 * The one release cycle a constraint admits, or null when it admits several,
 * none, or cannot be read. Examples, major.minor scheme:
 *   "8.1", "8.1.*", "~8.1.0", "==3.11.*", ">=8.1 <8.2"  → "8.1"
 *   ">=8.0", "^8.1", "~8.1", "5.7+", "8", "^7.4 || ^8.0" → null
 * Major scheme (Node.js): "20", "^20.11", "20.x", "~20.1" → "20"; ">=18" → null.
 */
export function singleCycle(constraint: string, scheme: CycleScheme): string | null {
  // Join an operator to its version: ">= 8.0" → ">=8.0".
  const text = constraint.trim().replace(/(\^|~=|~|===|==|!=|>=|<=|>|<|=)\s+/g, '$1');
  if (text === '' || /\s-\s/.test(text)) return null; // hyphen ranges: several cycles or unclear
  const alternatives = text.split(/\s*\|\|?\s*/);
  let cycle: string | null = null;
  for (const alternative of alternatives) {
    const found = alternativeCycle(alternative, scheme);
    if (found === null || (cycle !== null && found !== cycle)) return null;
    cycle = found;
  }
  return cycle;
}

/**
 * A constraint in one canonical spelling, used to show it and to recognise the
 * same requirement written twice: "5.7+", ">= 5.7" and "5.7 or later" are all
 * ">=5.7". Text it does not recognise is only trimmed and space-collapsed.
 */
export function normaliseConstraint(raw: string): string {
  let text = raw.trim().replace(/\s+/g, ' ');
  text = text.replace(/^≥\s*/, '>=').replace(/^(\d+(?:\.\d+)*)\s*\+$/, '>=$1');
  text = text.replace(/(\^|~=|~|===|==|!=|>=|<=|>|<|=)\s+/g, '$1');
  return text;
}

/** Same requirement, different spelling: ">=8.0.0" and ">=8" are one key. */
export function constraintKey(constraint: string): string {
  return constraint.replace(/(>=|<=|>|<)(\d+(?:\.\d+)*)/g, (_m, op: string, v: string) => `${op}${v.replace(/(\.0)+$/, '')}`);
}

/** True for a scanner result that is a requirement, not a version with a cycle. */
export function isRequirement(evidence: Artifact | Requirement): evidence is Requirement {
  return 'constraint' in evidence;
}

/**
 * Turns one piece of evidence into an artifact when it admits a single cycle,
 * else into a requirement that keeps the constraint as written.
 */
export function fromConstraint(
  ecosystem: Ecosystem,
  product: string,
  raw: string,
  location: Location,
): Artifact | Requirement {
  const constraint = normaliseConstraint(raw);
  const cycle = singleCycle(constraint, cycleSchemeFor(product));
  if (cycle !== null) return { ecosystem, product, cycle, locations: [location] };
  return { ecosystem, product, constraint, locations: [location] };
}

/**
 * A pinned version from a version file (".php-version", ".tool-versions").
 * Aliases ("lts/iron", "system", "latest") and non-numeric values return null:
 * they name no release. A numeric value too coarse for one cycle ("8" for PHP)
 * stays a requirement.
 */
export function fromVersionFile(
  ecosystem: Ecosystem,
  product: string,
  value: string,
  location: Location,
): Artifact | Requirement | null {
  if (!/^v?\d/.test(value)) return null;
  return fromConstraint(ecosystem, product, value, location);
}
