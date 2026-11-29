# Obituario – Blockers

**Last updated**: 2026-11-29  
**Phase**: A (core scaffolding and pure TypeScript logic)

## Resolved in this session

| ID | Was | Observed resolution |
|----|-----|---------------------|
| B1 | `npm install` held at the Kiro approval prompt (twice) | Approved. `npm install` exited 0: 161 packages added. `npm audit` reports 10 vulnerabilities (6 moderate, 1 high, 3 critical) in the dev dependency tree. Not triaged. |
| B2 | Typecheck unverified | First run failed, then fixed (see below). `npm run typecheck` now exits 0 for `tsconfig.json` and `tsconfig.node.json`. |
| B3 | Tests unverified | First run: 163 passed, 2 failed. Fixed. Now 165 of 165 pass in 3 files. Coverage 81.22 % lines against the 80 % gate. |
| B4 | Build unverified | `npm run build` exits 0. Vite built `dist/index.html` and one 142.83 kB JS bundle. |

## Failures observed and corrected

1. **Unused `Location` import** (TS6196) in `pythonScanner.ts`, `rubyScanner.ts`, `lambdaScanner.ts`. Removed the import. No behaviour change.
2. **Duplicated file** `tests/integration/orchestrator.test.ts` (612 lines, two copies; TS2300/TS2451/TS2393 errors). The second copy was the stale "static calendar" version. Rewrote the file with the single current copy. All 17 integration tests kept, including the Lambda HTTP-stub tests.
3. **`tsconfig.node.json`** raised TS2304 and TS7016 inside `node_modules` type files. Added `skipLibCheck` and `types: ["node"]`, matching the main config.
4. **`actionsScanner` missed `- uses:` steps** (2 test failures, same cause, each failed once). The regex `^\s*uses:` did not allow the YAML list prefix, so no action pin in a real workflow would have been detected. Changed to `^\s*(?:-\s+)?uses:`. Assertions unchanged.

5. **Lost source-citation assertion** (found in owner review). Removing the duplicated integration suite dropped `expect(finding?.eolInfo.sourceUrl).toContain('aws.amazon.com')`, and the HTTP-backed Lambda finding had no `sourceUrl` at all, because only the static calendar set one. `createEolFetcher` now attaches a `sourceUrl` to every result: the AWS Lambda runtime support policy page for `aws-lambda`, and `https://endoflife.date/<product>` otherwise. Unknown results carry none, so no citation is invented. The retained Lambda test now asserts the exact AWS URL on both `eolInfo.sourceUrl` and the migration plan, which is stricter than the original substring check. Two tests were added: a non-Lambda citation check in the integration suite and a fetcher unit test.

No test failed three times. No existing assertion or threshold was changed.

## Open items (not blocking Phase A gates)

| Item | Detail |
|------|--------|
| Adapters untested | `SystemClock.ts`, `FetchHttpClient.ts`, `NodeFileReader.ts` show 0 % coverage. The 80 % gate passes overall, but these three files have no tests. |
| `hookContext.ts` branches | 50 % branch coverage; lines 52-54 and 58-59 (the trimming fallbacks) are not exercised. |
| `tasks.md` | The `[x]` marks are still author-time marks. They have not been re-audited against these results. |
| `npm audit` | 10 vulnerabilities in dev dependencies, not reviewed. |
| Contract file naming | `scanner.contract.ts` does not match `*.test.ts`, so `vitest.config.ts` lists its exact path in `include`. |
| Workspace approval | Not a Phase A gate. No Git repository, commit, push, GitHub repo, or Pages deployment exists for Obituario. |
| Kiro evidence | No in-Kiro hook execution or MCP tool call has been observed. Both belong to Phase D. |

## Phase gate

Phase A verification gates (`verify`, `build`) pass after the source-URL correction. The owner's standing instruction is to proceed through A to E autonomously once each phase's evidence passes, so no separate sign-off is required. Phase B has not been started.
