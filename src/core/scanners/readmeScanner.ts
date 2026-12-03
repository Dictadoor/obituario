/**
 * README fallback: explicit PHP, MySQL and MariaDB requirements, in English or Spanish.
 *
 * Many PHP projects state their runtime and database only in prose. This
 * scanner reads that prose narrowly, so a passing mention never becomes a
 * finding. A line counts only when it is clearly labelled as a requirement:
 *   - it sits in a section whose heading names requirements ("Requirements",
 *     "Prerequisites", "Requisitos", "Requerimientos", ...) or under a line that
 *     is only such a label ("Requirements:"); or
 *   - the line itself says so ("Requires PHP 8.1", "Versión mínima: PHP 8.1").
 * Fenced code blocks are skipped. Every match is a documented clue
 * (evidence "documented") with its file, line and text.
 *
 * Which READMEs: the repository root, and the folder of each nested project
 * (a folder with its own composer.json), so a vendored library's README is not
 * attributed to the project.
 *
 * Versions keep their whole meaning:
 *   - "8.0 o superior", "5.7+", ">= 8.0", "Minimum PHP 8.0" and "Versión mínima: PHP 8.0"
 *     are minimums (">=8.0") and stay requirements;
 *   - every bound is kept: "PHP >=8.0 <8.3" is ">=8.0 <8.3";
 *   - alternatives keep their own bounds: "PHP 7.4 or 8.0+" is "7.4 || >=8.0";
 *   - wording it cannot read with certainty (a recommendation, an exclusion, an
 *     unread number) is kept as written (`asWritten`) and never evaluated.
 * Only a statement that admits exactly one cycle ("PHP 8.2") is looked up.
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Ecosystem, Location, Requirement } from '../models.js';
import { fromConstraint } from '../versionConstraint.js';

const DECODER = new TextDecoder();

export const README_NAME = /^readme(?:\.(?:md|markdown|txt|rst))?$/i;

/** Folders that hold a nested PHP project: those with their own composer.json. */
export function projectDirs(paths: Iterable<string>): Set<string> {
  const dirs = new Set<string>();
  for (const path of paths) {
    const slash = path.lastIndexOf('/');
    if (path.slice(slash + 1) === 'composer.json') dirs.add(slash === -1 ? '' : path.slice(0, slash));
  }
  return dirs;
}

/** True for a README at the root or beside a nested project's composer.json. */
export function isProjectReadme(path: string, dirs: ReadonlySet<string>): boolean {
  const slash = path.lastIndexOf('/');
  if (!README_NAME.test(path.slice(slash + 1))) return false;
  return slash === -1 || dirs.has(path.slice(0, slash));
}

const PRODUCTS: ReadonlyArray<{ name: RegExp; ecosystem: Ecosystem; product: string }> = [
  { name: /\bPHP\b/gi, ecosystem: 'php', product: 'php' },
  { name: /\bMySQL\b/gi, ecosystem: 'database', product: 'mysql' },
  { name: /\bMariaDB\b/gi, ecosystem: 'database', product: 'mariadb' },
];

/** Heading words that open a requirements section. */
const SECTION_WORDS = /\b(?:requirements?|prerequisites?|requisitos?|prerrequisitos?|requerimientos?)\b/i;
/** Words that label a single line as a requirement. */
const LINE_LABEL = /\b(?:requires?|required|requirements?|prerequisites?|minimum|requiere|requieren|requisitos?|requerid[oa]s?|requerimientos?|m[ií]nim[oa])\b/i;
/** A line that is only a label, such as "Requirements:" or "**Requisitos**". */
const LABEL_ONLY = /^[\s*_#]*(?:system\s+)?(?:requirements?|prerequisites?|requisitos?(?:\s+del\s+sistema)?|prerrequisitos?|requerimientos?)[\s*_]*:?[\s*_]*$/i;

/** Text allowed between the product name and its version: emphasis, colons, table bars, "version", "minimum". */
const LEAD = /^[\s*_`:|(]*(?:(?:version|versi[oó]n|server|servidor|minimum|m[ií]nim[oa])[\s*_`:|(]*)*/i;
/** One comparator and version. The version must end there: "8.0" in "8.0." but not in "8.0.1x". */
const COMPARATOR = /^\s*(>=|=>|≥|<=|=<|≤|==|=|>|<|\^|~)?\s*v?(\d+(?:\.\d+){0,2}(?:\.[xX*])?)(?!\d|\.\d)/i;
/** A further bound joined to the first: the "<8.3" in ">=8.0 <8.3". */
const AND_BOUND = /^\s*,?\s*(>=|=>|≥|<=|=<|≤|>|<|!=)\s*v?(\d+(?:\.\d+){0,2})(?!\d|\.\d)/i;
/** "or higher", "o superior", "y posteriores", "en adelante"... */
const OR_LATER =
  /^\s*\(?\s*(?:(?:or|and|o|y)\s+(?:higher|later|newer|above|greater|superior(?:es)?|mayor(?:es)?|posterior(?:es)?|m[aá]s\s+recientes?|m[aá]s\s+nuevas?)\b|en\s+adelante\b)/i;
/** "8.0 - 8.3", "8.0 to 8.3", "8.0 a 8.3", "8.0 hasta 8.3". */
const RANGE_TO = /^\s*(?:-|–|to|a|hasta)\s*v?(\d+(?:\.\d+){0,2})(?!\d|\.\d)/i;
/** Separator before another version of the same product: "7.4 or 8.0", "7.4 / 8.0", "7.4, 8.0". */
const ALTERNATIVE = /^\s*(?:,|\/|\|\||or\b|o\b)\s*(?=[<>=~^≥≤]|v?\d)/i;
/** Words that make the version mean something narrower than a requirement. */
const HEDGES = /\b(?:recommended|recomendad[oa]s?|recomienda|max(?:imum)?|m[aá]xim[oa]|tested|probad[oa])\b/i;
/** "Minimum PHP 8.0", "Versión mínima: PHP 8.0": a bare version is the lower bound. */
const MINIMUM = /\b(?:minimum|at\s+least|m[ií]nim[oa]|al\s+menos)\b/i;
/** Wording after a version that a requirement parser must not guess at. */
const UNREAD = /\d|[<>=~^≤≥+*]|\b(?:or|o)\s+(?:lower|earlier|older|below|less|inferior(?:es)?|anterior(?:es)?|menor(?:es)?|previas?)\b|\b(?:not|no|except|excepto|excluding|salvo|but|pero|below|under|until|hasta|up\s+to|through)\b/i;

const normOp = (op: string | undefined): string =>
  op === undefined ? '' : op === '=>' || op === '≥' ? '>=' : op === '=<' || op === '≤' ? '<=' : op;

/** One constraint at the start of `text`, with how much of it was read. */
function readConstraint(text: string, minimum: boolean): { constraint: string; length: number } | null {
  const first = COMPARATOR.exec(text);
  if (first === null || first[2] === undefined) return null;
  const op = normOp(first[1]);
  const version = first[2];
  let length = first[0].length;
  let constraint: string;
  const tail = text.slice(length);
  if (op !== '') {
    constraint = `${op}${version}`;
  } else if (tail.startsWith('+')) {
    constraint = `>=${version}`;
    length += 1;
  } else {
    const later = OR_LATER.exec(tail);
    const range = later === null ? RANGE_TO.exec(tail) : null;
    if (later !== null) {
      constraint = `>=${version}`;
      length += later[0].length;
    } else if (range !== null) {
      constraint = `${version} - ${range[1]}`;
      length += range[0].length;
    } else {
      constraint = minimum ? `>=${version}` : version;
    }
  }
  // Every further explicit bound is kept: ">=8.0 <8.3" is not ">=8.0".
  for (let bound = AND_BOUND.exec(text.slice(length)); bound !== null; bound = AND_BOUND.exec(text.slice(length))) {
    constraint += ` ${normOp(bound[1])}${bound[2]}`;
    length += bound[0].length;
  }
  return { constraint, length };
}

/** A product's statement on one line: a constraint it understood, or the wording kept as written. */
type Statement = { constraint: string; asWritten: boolean };

/**
 * What one line says about one product, or null when it names no version for it.
 * Uncertain wording (a recommendation, an exclusion, an unread number) is kept
 * as written and never evaluated, so nothing is guessed.
 */
function statementOnLine(line: string, name: RegExp): Statement | null {
  const minimum = MINIMUM.test(line);
  const hedged = HEDGES.test(line);
  const understood: string[] = [];
  const written: string[] = [];
  let uncertain = false;
  name.lastIndex = 0;
  for (let m = name.exec(line); m !== null; m = name.exec(line)) {
    const rest = line.slice(m.index + m[0].length);
    const body = rest.slice(LEAD.exec(rest)?.[0].length ?? 0);
    const first = readConstraint(body, minimum);
    if (first === null) continue;
    const parts = [first.constraint];
    let pos = first.length;
    for (let sep = ALTERNATIVE.exec(body.slice(pos)); sep !== null; sep = ALTERNATIVE.exec(body.slice(pos))) {
      const next = readConstraint(body.slice(pos + sep[0].length), minimum);
      if (next === null) break;
      parts.push(next.constraint);
      pos += sep[0].length + next.length;
    }
    // The clause ends at a separator or at the next product named on the line.
    const after = body.slice(pos);
    const end = after.search(/[;|/]|\bPHP\b|\bMySQL\b|\bMariaDB\b|\.(?:\s|$)/i);
    const clause = end === -1 ? after : after.slice(0, end);
    // "Minimum PHP 7.4 or 8.0" has no single meaning: which one is the minimum?
    if (hedged || UNREAD.test(clause) || (minimum && parts.length > 1)) uncertain = true;
    written.push(`${body.slice(0, pos)}${clause}`.trim().replace(/[\s.,:;]+$/, '').replace(/\s+/g, ' ').slice(0, 120));
    understood.push(...parts);
  }
  if (understood.length === 0) return null;
  // Several versions of one product on one line are alternatives ("PHP 7.4 or 8.0").
  return uncertain ? { constraint: written.join(' · '), asWritten: true } : { constraint: understood.join(' || '), asWritten: false };
}

interface Heading {
  text: string;
  /** Lines the heading uses: 1 for "## Title", 2 for a setext title and its underline. */
  span: 1 | 2;
}

function headingAt(lines: readonly string[], i: number): Heading | null {
  const line = lines[i] ?? '';
  const atx = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
  if (atx !== null) return { text: atx[1] ?? '', span: 1 };
  const next = lines[i + 1] ?? '';
  const isText = line.trim() !== '' && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && !/^\s*[=\-~^]+\s*$/.test(line);
  if (isText && /^\s*(?:={3,}|-{3,}|~{3,}|\^{3,})\s*$/.test(next)) return { text: line.trim(), span: 2 };
  return null;
}

export async function readmeScanner(files: FileEntry[]): Promise<Array<Artifact | Requirement>> {
  const dirs = projectDirs(files.map(f => f.path));
  const found: Array<Artifact | Requirement> = [];

  for (const file of files) {
    if (!isProjectReadme(file.path, dirs)) continue;
    const lines = DECODER.decode(await file.read()).split(/\r?\n/);
    /** 'heading': inside a requirements section; 'label': under a "Requirements:" line. */
    let section: 'heading' | 'label' | null = null;
    let sectionHasContent = false;
    let fenced = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (/^\s*(?:```|~~~)/.test(line)) {
        fenced = !fenced;
        continue;
      }
      if (fenced) continue;

      const heading = headingAt(lines, i);
      if (heading !== null) {
        section = SECTION_WORDS.test(heading.text) ? 'heading' : null;
        sectionHasContent = false;
        i += heading.span - 1;
        continue;
      }
      if (LABEL_ONLY.test(line)) {
        section = 'label';
        sectionHasContent = false;
        continue;
      }
      if (line.trim() === '') {
        // A "Requirements:" label covers the block right under it.
        if (section === 'label' && sectionHasContent) section = null;
        continue;
      }
      sectionHasContent = true;

      if (section === null && !LINE_LABEL.test(line)) continue;
      const raw = line.trim().slice(0, 200);
      for (const product of PRODUCTS) {
        const statement = statementOnLine(line, product.name);
        if (statement === null) continue;
        const location: Location = { file: file.path, line: i + 1, raw, evidence: 'documented' };
        if (statement.asWritten) {
          // Kept as written, with its evidence, and never evaluated.
          found.push({ ecosystem: product.ecosystem, product: product.product, constraint: statement.constraint, asWritten: true, locations: [location] });
        } else {
          found.push(fromConstraint(product.ecosystem, product.product, statement.constraint, location));
        }
      }
    }
  }

  return found;
}
