# Overnight report — Obituario

Date: 2026-11-29

Phases completed: A [x] (verified: 167 tests, 81.33 % lines, build exit 0; owner approved) B [ ] C [ ] D [ ] E [ ]

| Gate | Observed result |
| --- | --- |
| `npm install` | Exit 0 after Kiro approval. 161 packages added. `npm audit` reports 10 dev-dependency vulnerabilities, not triaged. |
| `npm run typecheck` | Exit 0 for `tsconfig.json` and `tsconfig.node.json`, after fixing three unused imports, a duplicated test file, and a missing `skipLibCheck`. |
| `npm run verify` | Exit 0, re-run after the source-URL correction below. 3 test files, 167 of 167 tests pass. Coverage 81.33 % statements and lines, 80.47 % branches, 88.37 % functions, against thresholds of 80 / 75 / 80 / 80. |
| `npm run build` | Exit 0, re-run after the correction. Vite produced `dist/index.html` and a 142.83 kB JS bundle. |
| GitHub repository and Pages | Not published for Obituario. `gh auth status` was not checked. |
| Commits and push | 0. The workspace has no Git history or remote. |

## What Kiro built

Kiro IDE authored the requirements, design, task list, steering, React and TypeScript scaffold, MIT license, lifecycle core, scanners, Node adapters, provider data, fixtures, and 165 tests across unit, integration, and scanner-contract files. The React entry point is a placeholder. Phases B through E have not started.

The core separates unknown lifecycle data from confirmed end of life: `eol:false` is alive, `eol:true` is dead with an unknown date, and a missing result is unknown. AWS Lambda runtimes use the endoflife.date `aws-lambda` product and keep `eol` and `support` dates separate. The static provider calendar covers only OpenAI, Anthropic and Google model IDs, each with a source URL.

The sibling **Obituarios** is a separate earlier prototype. Its repository, commits, and CI do not verify this workspace.

## Defects found by running the gates

- `actionsScanner` did not match `- uses: owner/action@v3`, the normal YAML step form, so no action pin in a real workflow would have been detected. Fixed. This was the only product bug; the tests that caught it were not changed.
- `tests/integration/orchestrator.test.ts` contained two copies of itself, the second a stale version. Replaced with the single current copy.
- That cleanup dropped the assertion `eolInfo.sourceUrl` contains `aws.amazon.com`, and the HTTP-backed Lambda finding had no source URL. `createEolFetcher` now attaches one to every result (the AWS Lambda runtime support policy page for `aws-lambda`, the endoflife.date product page otherwise, none for unknown). The Lambda test asserts the exact AWS URL on the finding and in the migration plan. Two tests were added; none were removed or loosened.
- `tsconfig.node.json` lacked `skipLibCheck`. Added.
- Three scanners imported an unused `Location` type. Removed.

## Open items

- Adapters (`SystemClock`, `FetchHttpClient`, `NodeFileReader`) have 0 % coverage. The overall gate passes, but they have no tests.
- `hookContext.ts` has 50 % branch coverage.
- The `[x]` marks in `.kiro/specs/obituario/tasks.md` are author-time marks and have not been audited against these results.
- `tests/contracts/scanner.contract.ts` runs only because its exact path is listed in `vitest.config.ts`.
- No in-Kiro hook execution or MCP tool call has been observed. Both are Phase D.
- Nothing is published, committed, or pushed.

## Next

Phase A is verified and approved by the owner. Phase B (GitHub and ZIP inputs) is next, then C through E in order. Verify GitHub authentication before any publish step.
