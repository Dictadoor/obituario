/**
 * Obituario – lifecycle data recorded for the offline demo edition.
 *
 * Recorded on 2026-11-29 from the public endoflife.date API. Nothing here is
 * invented or estimated:
 *
 *   RECORDED_CYCLES  Exact bodies of GET https://endoflife.date/api/{product}/{cycle}.json
 *   RECORDED_LISTS   Rows of GET https://endoflife.date/api/{product}.json, keeping only
 *                    the fields the successor logic reads (cycle, releaseDate, eol, lts,
 *                    support) and only rows released on or after the declared demo cycle,
 *                    because pickSuccessor never considers older rows.
 *
 * The demo evaluates these dates against the visitor's real clock, so the
 * countdowns move with time while the recorded dates stay fixed. The UI says
 * the data was recorded on RECORDED_ON.
 */

import type { HttpClient } from '../../core/ports.js';

export const RECORDED_ON = '2026-11-29';
export const RECORDED_FROM = 'https://endoflife.date/api';

export const RECORDED_CYCLES: Readonly<Record<string, unknown>> = {
  'nodejs/18': {
    releaseDate: '2022-04-19', lts: '2022-10-25', eol: '2025-04-30', latest: '18.20.8',
    latestReleaseDate: '2025-03-27', support: '2023-10-18', extendedSupport: true,
  },
  'python/3.11': {
    releaseDate: '2022-10-24', eol: '2027-10-31', latest: '3.11.18', latestReleaseDate: '2026-10-25',
    pep: 'PEP-0664', lts: false, support: '2024-04-01',
  },
  'go/1.21': {
    releaseDate: '2023-08-08', eol: '2024-08-13', latest: '1.21.13', latestReleaseDate: '2024-08-06', lts: false,
  },
  'ruby/3.2': {
    releaseDate: '2022-12-25', eol: '2026-03-31', latest: '3.2.11', latestReleaseDate: '2026-03-27', lts: false,
  },
  'dotnet/8': {
    releaseDate: '2023-11-14', lts: true, eol: '2026-11-10', latest: '8.0.34', latestReleaseDate: '2026-11-10',
  },
  'ubuntu/22.04': {
    codename: 'Jammy Jellyfish', lts: true, releaseDate: '2022-04-21', eol: '2027-06-01', latest: '22.04.5',
    latestReleaseDate: '2024-09-12', support: '2024-09-30', extendedSupport: '2032-04-21',
  },
  'aws-lambda/nodejs18.x': {
    releaseLabel: 'Node.js 18', releaseDate: '2022-11-18', eol: '2027-08-31',
    link: 'https://aws.amazon.com/blogs/compute/node-js-18-x-runtime-now-available-in-aws-lambda/',
    lts: false, support: '2025-09-01',
  },
  'aws-lambda/python3.12': {
    releaseLabel: 'Python 3.12', releaseDate: '2023-12-14', eol: '2029-01-10',
    link: 'https://aws.amazon.com/about-aws/whats-new/2023/12/aws-lambda-support-python-3-12/',
    lts: false, support: '2028-10-31',
  },
};

export const RECORDED_LISTS: Readonly<Record<string, readonly Record<string, unknown>[]>> = {
  nodejs: [
    { cycle: '26', releaseDate: '2026-05-05', lts: '2026-10-28', eol: '2029-04-30', support: '2027-10-27' },
    { cycle: '25', releaseDate: '2025-10-15', eol: '2026-06-01', lts: false, support: '2026-04-01' },
    { cycle: '24', releaseDate: '2025-05-06', lts: '2025-10-28', eol: '2028-04-30', support: '2026-10-20' },
    { cycle: '23', releaseDate: '2024-10-16', eol: '2025-06-01', lts: false, support: '2025-04-01' },
    { cycle: '22', releaseDate: '2024-04-24', lts: '2024-10-29', eol: '2027-04-30', support: '2025-10-21' },
    { cycle: '21', releaseDate: '2023-10-17', eol: '2024-06-01', lts: false, support: '2024-04-01' },
    { cycle: '20', releaseDate: '2023-04-18', lts: '2023-10-24', eol: '2026-04-30', support: '2024-10-22' },
    { cycle: '19', releaseDate: '2022-10-18', eol: '2023-06-01', lts: false, support: '2023-04-01' },
    { cycle: '18', releaseDate: '2022-04-19', lts: '2022-10-25', eol: '2025-04-30', support: '2023-10-18' },
  ],
  python: [
    { cycle: '3.15', releaseDate: '2026-10-09', eol: '2031-10-31', lts: false, support: '2028-10-09' },
    { cycle: '3.14', releaseDate: '2025-10-07', eol: '2030-10-31', lts: false, support: '2027-10-01' },
    { cycle: '3.13', releaseDate: '2024-10-07', eol: '2029-10-31', lts: false, support: '2026-10-01' },
    { cycle: '3.12', releaseDate: '2023-10-02', eol: '2028-10-31', lts: false, support: '2025-04-02' },
    { cycle: '3.11', releaseDate: '2022-10-24', eol: '2027-10-31', lts: false, support: '2024-04-01' },
  ],
  go: [
    { cycle: '1.27', releaseDate: '2026-08-19', eol: false, lts: false },
    { cycle: '1.26', releaseDate: '2026-02-10', eol: false, lts: false },
    { cycle: '1.25', releaseDate: '2025-08-12', eol: '2026-08-19', lts: false },
    { cycle: '1.24', releaseDate: '2025-02-11', eol: '2026-02-10', lts: false },
    { cycle: '1.23', releaseDate: '2024-08-13', eol: '2025-08-12', lts: false },
    { cycle: '1.22', releaseDate: '2024-02-06', eol: '2025-02-11', lts: false },
    { cycle: '1.21', releaseDate: '2023-08-08', eol: '2024-08-13', lts: false },
  ],
  ruby: [
    { cycle: '4.0', releaseDate: '2025-12-25', eol: '2029-03-31', lts: false },
    { cycle: '3.4', releaseDate: '2024-12-24', eol: '2028-03-31', lts: false },
    { cycle: '3.3', releaseDate: '2023-12-25', eol: '2027-03-31', lts: false },
    { cycle: '3.2', releaseDate: '2022-12-25', eol: '2026-03-31', lts: false },
  ],
  dotnet: [
    { cycle: '11', releaseDate: '2026-11-10', eol: '2028-11-14', lts: false },
    { cycle: '10', releaseDate: '2025-11-11', lts: true, eol: '2028-11-14' },
    { cycle: '9', releaseDate: '2024-11-12', eol: '2026-11-10', lts: false },
    { cycle: '8', releaseDate: '2023-11-14', lts: true, eol: '2026-11-10' },
  ],
  ubuntu: [
    { cycle: '26.10', releaseDate: '2026-10-15', eol: '2027-07-15', lts: false, support: '2027-07-15' },
    { cycle: '26.04', lts: true, releaseDate: '2026-04-23', eol: '2031-05-29', support: '2031-05-29' },
    { cycle: '25.10', releaseDate: '2025-10-09', eol: '2026-07-01', lts: false, support: '2026-07-01' },
    { cycle: '25.04', releaseDate: '2025-04-17', eol: '2026-01-17', lts: false, support: '2026-01-17' },
    { cycle: '24.10', releaseDate: '2024-10-10', eol: '2025-07-10', lts: false, support: '2025-07-10' },
    { cycle: '24.04', lts: true, releaseDate: '2024-04-25', eol: '2029-05-31', support: '2029-05-31' },
    { cycle: '23.10', releaseDate: '2023-10-12', eol: '2024-07-12', lts: false, support: '2024-07-12' },
    { cycle: '23.04', releaseDate: '2023-04-20', eol: '2024-01-20', lts: false, support: '2024-01-20' },
    { cycle: '22.10', releaseDate: '2022-10-20', eol: '2023-07-20', lts: false, support: '2023-07-20' },
    { cycle: '22.04', lts: true, releaseDate: '2022-04-21', eol: '2027-06-01', support: '2024-09-30' },
  ],
  'aws-lambda': [
    { cycle: 'java17.al2023', releaseDate: '2026-07-31', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'java11.al2023', releaseDate: '2026-07-31', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'java8.al2023', releaseDate: '2026-07-31', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'ruby4.0', releaseDate: '2026-04-30', eol: '2029-05-31', lts: false, support: '2029-03-31' },
    { cycle: 'dotnet10', releaseDate: '2026-01-08', eol: '2029-01-15', lts: false, support: '2028-11-14' },
    { cycle: 'nodejs24.x', releaseDate: '2025-11-25', eol: '2028-07-01', lts: false, support: '2028-04-30' },
    { cycle: 'python3.14', releaseDate: '2025-11-18', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'java25', releaseDate: '2025-11-14', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'ruby3.4', releaseDate: '2025-03-27', eol: '2028-05-31', lts: false, support: '2028-03-31' },
    { cycle: 'dotnet9', releaseDate: '2024-12-09', eol: true, lts: false, support: '2026-11-10' },
    { cycle: 'nodejs22.x', releaseDate: '2024-11-22', eol: '2027-08-31', lts: false, support: '2027-05-30' },
    { cycle: 'python3.13', releaseDate: '2024-11-14', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'ruby3.3', releaseDate: '2024-04-04', eol: '2027-08-31', lts: false, support: '2027-03-31' },
    { cycle: 'dotnet8', releaseDate: '2024-02-22', eol: '2027-08-31', lts: false, support: '2026-11-10' },
    { cycle: 'python3.12', releaseDate: '2023-12-14', eol: '2029-01-10', lts: false, support: '2028-10-31' },
    { cycle: 'java21', releaseDate: '2023-11-17', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'nodejs20.x', releaseDate: '2023-11-15', eol: '2027-08-31', lts: false, support: '2026-04-30' },
    { cycle: 'provided.al2023', releaseDate: '2023-11-10', eol: '2029-08-31', lts: false, support: '2029-06-30' },
    { cycle: 'python3.11', releaseDate: '2023-07-27', eol: '2027-08-31', lts: false, support: '2027-06-30' },
    { cycle: 'ruby3.2', releaseDate: '2023-06-07', eol: '2027-08-31', lts: false, support: '2026-03-31' },
    { cycle: 'java17', releaseDate: '2023-04-27', eol: '2027-08-31', lts: false, support: '2027-06-30' },
    { cycle: 'python3.10', releaseDate: '2023-04-18', eol: '2027-08-31', lts: false, support: '2026-10-31' },
    { cycle: 'nodejs18.x', releaseDate: '2022-11-18', eol: '2027-08-31', lts: false, support: '2025-09-01' },
  ],
};

/**
 * An HttpClient that answers endoflife.date URLs from the recording and 404s
 * everything else, exactly like the live API does for an unknown product.
 */
export function recordedHttpClient(): HttpClient {
  const prefix = `${RECORDED_FROM}/`;
  return {
    get: async (url: string) => {
      let key: string | null = null;
      if (url.startsWith(prefix) && url.endsWith('.json')) {
        try {
          key = url.slice(prefix.length, -'.json'.length).split('/').map(decodeURIComponent).join('/');
        } catch {
          key = null;
        }
      }
      const body = key === null ? undefined : (RECORDED_CYCLES[key] ?? RECORDED_LISTS[key]);
      return body === undefined
        ? { ok: false, status: 404, json: async () => null }
        : { ok: true, status: 200, json: async () => structuredClone(body) };
    },
  };
}
