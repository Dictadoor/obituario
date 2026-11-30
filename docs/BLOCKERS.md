# Obituario – Blockers

**Last updated**: 2026-11-30 (UTC)
**Phase**: C (candlelit UI, CLI)

## Current state

No blocker. Local Phase C gates pass. Publication of Phase C (push, then CI and Pages on the new head, then the browser check against the deployed URL) is the remaining step and is recorded in `docs/overnight-report.md` once done.

## Closed in Phase C

| ID | Item | Evidence |
|----|------|----------|
| B6 | No real-browser run of the tree transport | Closed. `scripts/browser-smoke.mjs` drove Chrome 158 (playwright-core, no browser download) against the production build served on localhost, a real cross-origin page. It scanned https://github.com/Dictadoor/obituario at `e445536`: 59 files, 38 notices, about 7.5 s. Hosts: `api.github.com` 3, `raw.githubusercontent.com` 59, `endoflife.date` 25, never `codeload.github.com`, no Authorization header. 15 of 15 checks pass (`docs/evidence/browser-smoke.json`). |
| B7 | Browser CORS of the endpoints the app uses | Measured with an `Origin` header: endoflife.date `/api/nodejs/18.json` 200 with `Access-Control-Allow-Origin: *`; `api.github.com` git/trees 200 with `*`; `raw.githubusercontent.com` at a full SHA 200 with `*`. |

## Defects found while building Phase C, all fixed

1. **gzip Content-Length (found by the real browser, attempt 1 of 3).** The first browser scan failed after 43 raw downloads with `archive-too-large`. Measured: the 8-byte `tests/fixtures/sample-repo/.nvmrc` arrives with `Content-Encoding: gzip` and `Content-Length: 28`. The Phase B per-file cap compared Content-Length (encoded size) with the tree-declared decoded size. The early check is now off for raw files, and the cap is enforced on decoded bytes while streaming. The Phase B test that asserted the early rejection was replaced, with the reason in the file, by a test of the measured case plus a test that oversize decoded content is still rejected.
2. **Missing favicon** caused a console 404 in the demo. An inline SVG favicon was added.
3. **Browser check precision (attempt 3).** The remaining console 404s were all endoflife.date answers for GitHub Action pins (`actions/checkout`, `actions/setup-node`, `actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`), which endoflife.date does not track. The script now attributes every HTTP error to its host and fails on anything else.
4. **Migration targets (owner requirement from Phase A, previously only documented).** Plans named endoflife.date `latest`, the newest patch of the declared cycle, for example "upgrade to 18.20.8" for dead Node 18. `src/core/successor.ts` now picks a still-supported newer cycle from the product's cycle list, preferring LTS, and keeps AWS Lambda in the same language family with its AWS deprecation date respected. The test "uses latestRelease when provided" asserted the old behaviour and was replaced, with the reason in the file.
5. **.NET cycle naming.** `/api/dotnet/8.0.json` is 404; endoflife.date uses `8`. .NET 5+ now maps to the major version; .NET Core keeps `3.1`. Expected values `8.0` and `7.0` were updated in 9 assertions, each file noting why.
6. **Docker image slugs (owner requirement from Phase A, not done then).** `node` maps to `nodejs`, `postgres` to `postgresql`, `golang` to `go`, `mongo` to `mongodb`. Two assertions were updated.
7. **Reading policy.** The orchestrator opened every non-excluded file at once. It now opens only scan targets, with at most 16 reads in flight, and `NodeFileReader` no longer walks into excluded directories.
8. **Duplicate accessible names.** The same runtime can appear twice (Node 18 as runtime and as base image). Each notice and plan button now includes its kind.

No test failed three times. No threshold was changed. Coverage now also measures `src/app` and `src/cli`.

## Open, not blocking

| Item | Detail |
|------|--------|
| GitHub Actions pins | Still sent to endoflife.date, which always answers 404. Harmless (shown as unknown), but wasted requests. |
| Lambda status | Status follows endoflife.date `eol` (the AWS block-update date). The AWS deprecation date is shown separately as "Active support ended". |
| `npm audit` | 10 dev-dependency vulnerabilities, not triaged. |
| `hookContext.ts` | 50 % branch coverage. |
| Kiro evidence | No in-Kiro hook run or MCP call yet (Phase D). |
