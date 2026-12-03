/**
 * Obituario – EOL Fetcher
 * Retrieves end-of-life data from endoflife.date.
 * Caches responses per (product, cycle) within one scan run.
 * Never invents or estimates dates.
 *
 * endoflife.date `eol` field semantics (three-way distinction):
 *
 *   string  → ISO-8601 EOL date (known past or future date)
 *             → eolDate = that string, evaluator computes dead/critical/endangered/alive
 *
 *   false   → Provider confirmed no EOL is planned
 *             → noEolPlanned = true, eolDate = null, evaluator returns alive
 *
 *   true    → EOL has occurred but no specific date was recorded
 *             → deadWithUnknownDate = true, eolDate = null
 *             → evaluator sees null + deadWithUnknownDate and returns dead
 *             → distinct from 404/missing data (unknown)
 *
 * Migration targets:
 *   endoflife.date `latest` is the newest patch of the *queried* cycle, so it is
 *   stored as `latestRelease` for information only and is never a target. When a
 *   Clock is supplied, the fetcher also reads the product's cycle list
 *   (GET /api/{product}.json, cached once per product) and sets `successor` to a
 *   still-supported newer cycle chosen by pickSuccessor (same language family for
 *   AWS Lambda). No successor is computed for noEolPlanned cycles.
 */

import type { Clock, HttpClient } from './ports.js';
import type { EolInfo } from './models.js';
import { pickSuccessor } from './successor.js';

const BASE_URL = 'https://endoflife.date/api';

/**
 * Authoritative policy pages for products whose lifecycle is set by a vendor
 * policy rather than by the upstream project. These override the default
 * endoflife.date product page as the cited source.
 */
export const SOURCE_URL_OVERRIDES: Readonly<Record<string, string>> = {
  // AWS Lambda runtime support policy and deprecation schedule
  'aws-lambda': 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html',
};

/** Returns the page that backs a (product) lifecycle result. */
export function sourceUrlFor(product: string): string {
  return SOURCE_URL_OVERRIDES[product] ?? `https://endoflife.date/${encodeURIComponent(product)}`;
}

/** Shape of a successful endoflife.date cycle response. */
interface EolDateResponse {
  eol: string | boolean;
  /** Active-support end date (security-only begins after this). */
  support?: string | null;
  /** End of extended coverage after `eol` (a date), or true/false when no date is recorded. */
  extendedSupport?: string | boolean | null;
  lts?: string | boolean;
  /** Newest patch release of this cycle (not a successor recommendation). */
  latest?: string;
  latestReleaseDate?: string;
  releaseDate?: string;
}

function isEolDateResponse(val: unknown): val is EolDateResponse {
  if (typeof val !== 'object' || val === null) return false;
  return 'eol' in val;
}

/**
 * Creates a fetcher function bound to the provided HttpClient.
 *
 * Returns a function: (product, cycle) → EolInfo | null
 *   null    = 404 or unrecognised body (cycle truly unknown)
 *   EolInfo = structured data (eolDate may still be null — see semantics above)
 */
export function createEolFetcher(http: HttpClient, clock?: Clock) {
  const cache = new Map<string, EolInfo | null>();
  const productLists = new Map<string, Promise<unknown>>();

  /** The product's cycle list, fetched at most once per product; null on any failure. */
  const productList = (product: string): Promise<unknown> => {
    let pending = productLists.get(product);
    if (pending === undefined) {
      pending = (async () => {
        try {
          const response = await http.get(`${BASE_URL}/${encodeURIComponent(product)}.json`);
          return response.ok ? await response.json() : null;
        } catch {
          return null;
        }
      })();
      productLists.set(product, pending);
    }
    return pending;
  };

  return async function fetchEolInfo(
    product: string,
    cycle: string,
  ): Promise<EolInfo | null> {
    const cacheKey = `${product}::${cycle}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey) ?? null;
    }

    const url = `${BASE_URL}/${encodeURIComponent(product)}/${encodeURIComponent(cycle)}.json`;
    let result: EolInfo | null = null;

    try {
      const response = await http.get(url);
      if (response.ok) {
        const data = await response.json();
        if (isEolDateResponse(data)) {
          let eolDate: string | null = null;
          let noEolPlanned: boolean | undefined;
          let deadWithUnknownDate: boolean | undefined;

          if (typeof data.eol === 'string') {
            // Known ISO date — evaluator will determine status from days remaining
            eolDate = data.eol;
          } else if (data.eol === false) {
            // Provider explicitly says no EOL is planned
            noEolPlanned = true;
          } else if (data.eol === true) {
            // EOL has occurred but no specific date was recorded by endoflife.date
            deadWithUnknownDate = true;
          }
          // If none matched: eolDate stays null, no flags set → evaluator returns unknown

          result = {
            eolDate,
            ...(noEolPlanned ? { noEolPlanned } : {}),
            ...(deadWithUnknownDate ? { deadWithUnknownDate } : {}),
            lts: typeof data.lts === 'boolean' ? data.lts : undefined,
            // data.latest is the newest patch of the queried cycle, stored for display only
            latestRelease: typeof data.latest === 'string' ? data.latest : undefined,
            // support = active-support end date (security-only begins after this)
            supportDate: typeof data.support === 'string' ? data.support : undefined,
            // extendedSupport = end of extended coverage after eol; only a date is kept
            ...(typeof data.extendedSupport === 'string' ? { extendedSupportDate: data.extendedSupport } : {}),
            sourceUrl: sourceUrlFor(product),
          };
        }
      }
      // 404 → product/cycle entirely unknown → result stays null
    } catch {
      // Network error → result stays null; real tests never reach here (mocked)
    }

    if (result !== null && clock !== undefined && result.noEolPlanned !== true) {
      const today = clock.now().toISOString().slice(0, 10);
      const successor = pickSuccessor(await productList(product), product, cycle, today);
      if (successor !== null) result.successor = successor;
    }

    cache.set(cacheKey, result);
    return result;
  };
}

export type EolFetcher = ReturnType<typeof createEolFetcher>;
