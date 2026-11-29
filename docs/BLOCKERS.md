# Obituario – Blockers

**Last updated**: 2026-11-29  
**Phase**: B (public GitHub and ZIP inputs)

## Current blocker

| ID | Blocker | State |
|----|---------|-------|
| B5 | Gate for the browser CORS fix | Resolved. Local: `npm run verify` exit 0, 9 test files, 346 of 346 tests, coverage 90.35 % statements and lines, 87.81 % branches, 97.56 % functions; `npm run build` with `VITE_BASE=/obituario/` exit 0; every new test passed on its first run. Published: commits `20f8069`, `32dc595`, `709e34b` pushed (`2e34ef0..709e34b`); CI run `46320470416` and Pages run `46320470395` both succeeded on `709e34b`. |
| B6 | No real-browser run of the tree transport | Open, carried into Phase C. The Pages site still serves only the placeholder, so nothing in a browser calls the loader yet. The CORS headers of the commits, trees and raw endpoints have not been measured. |

## Phase B, measured state

| Item | State |
|------|-------|
| Published head | `2e34ef0` on https://github.com/Dictadoor/obituario. CI run `46308675981` and Pages run `46308675945` both succeeded (confirmed by the owner). |
| Pages | https://dictadoor.github.io/obituario/ returns HTTP 200 and serves only the placeholder. |
| Published browser path | Broken by design error. codeload.github.com answers `Access-Control-Allow-Origin: https://render.githubusercontent.com` (owner measurement), so the zipball loader cannot run in a browser on our origin. The UI does not call it yet. |
| Local fix | `GitHubTreeLoader` (commit SHA → recursive tree → raw files pinned to the SHA). Unverified, uncommitted. |
| Unmeasured | CORS headers on `api.github.com` commits/trees endpoints and on `raw.githubusercontent.com`. No real-browser test. |

## Corrections made in Phase B review

1. **Zipball CORS assumption.** The published loader comment claimed codeload allows anonymous cross-origin reads. Measurement showed it does not. The zipball loader is now documented as Node-only, and the browser uses the tree transport. No proxy.
2. **Raw byte bound.** The first draft of the tree loader capped each raw download at `maxFileBytes` and checked the total only after every file was stored. Each body is now capped at its own tree-declared size while it is read and rejected at the first chunk past it. Because declared sizes were already checked against the total limit, this also bounds the total. The redundant after-the-fact sum was removed.
   - Changed test: "fails when downloaded content exceeds the total limit" still asserts `uncompressed-too-large`. Its fixture declared 1 byte per file while serving 30, which only reached the total check through the old flawed path. It now declares honest sizes and also asserts that no raw request is made.
   - That original understated fixture is now the regression "rejects a raw response larger than its tree-declared size", expecting `archive-too-large`. Added: oversize-but-under-`maxFileBytes` body, Content-Length above declared size, an endless stream that must be cancelled, and the exact-size boundary.
3. **Concurrency guard.** A `NaN` concurrency would have produced zero workers and an empty result. It now falls back to the default, with a test.

## Phase A (closed)

Verified with 167 tests (81.33 % lines) and a clean build, then committed (`e680b9b`..`648c3d1`) and pushed. Failures fixed during A: unused imports, a duplicated integration file, `tsconfig.node.json` `skipLibCheck`, the `actionsScanner` `- uses:` regex, and the restored AWS source-URL assertion.

## Open, not blocking

| Item | Detail |
|------|--------|
| `npm audit` | 10 vulnerabilities in dev dependencies, not reviewed. |
| `hookContext.ts` | 50 % branch coverage. |
| Kiro evidence | No in-Kiro hook run or MCP tool call yet (Phase D). |
