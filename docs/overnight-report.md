# Overnight report — Obituario

Date: 2026-11-29

Phases completed: A [x] B [x] (gates green locally and in CI on `709e34b`; real-browser check carried into C) C [ ] D [ ] E [ ]

## First publication (origin/main was `2e34ef0`; see the CORS fix section for the current head)

| Item | Evidence |
| --- | --- |
| Repository | https://github.com/Dictadoor/obituario (public). Created by `gh repo create` after `gh auth status` succeeded for account `Dictadoor` (scopes `gist`, `read:org`, `repo`, `workflow`). |
| Phase A baseline | Commits `e680b9b`, `b2d3047`, `cab777c`, `648c3d1`. Verified before commit: `npm run verify` 167 of 167 tests, 81.33 % lines; `npm run build` exit 0. |
| Initial Phase B | Commits `dc411e1` (GitHub URL parsing, archive limits), `f06e027` (ZIP reader, zipball loader), `cab4b58` (tests), `2e34ef0` (CI and Pages workflows). Local gate at `2e34ef0`: 7 test files, 263 of 263 tests, coverage 88.8 % lines, 85.63 % branches, 96.92 % functions; build with `VITE_BASE=/obituario/` exit 0. |
| CI | Run `46308675981` on `2e34ef0`: success. Confirmed independently by the owner. |
| Pages deploy | Run `46308675945` on `2e34ef0`: success. Pages enabled with `build_type=workflow`. |
| Pages site | https://dictadoor.github.io/obituario/ answered HTTP 200 and references `/obituario/assets/index-CXp7zLus.js`. It serves only the Phase A placeholder page; no scanning UI exists yet. Confirmed independently by the owner. |

## Browser CORS finding (measured, not assumed)

- `api.github.com/repos/{o}/{r}/zipball`: `302 Found`, `Access-Control-Allow-Origin: *`, exposes `X-RateLimit-*` (measured in Kiro).
- Redirect target `codeload.github.com/...`: `200`, `Access-Control-Allow-Origin: https://render.githubusercontent.com` (measured by the owner; the Kiro attempt stopped at an approval prompt).
- Consequence: the published zipball loader cannot work from a browser on our origin. It stays the Node transport (CLI, MCP, tests). The published commit's code comment claiming browser support was wrong.

## The CORS fix: verified locally and in CI

Local gate: `npm run verify` exit 0, 9 test files, 346 of 346 tests, coverage 90.35 % statements and lines, 87.81 % branches, 97.56 % functions; `npm run build` with `VITE_BASE=/obituario/` exit 0. Every new test passed on its first run.

Published: `20f8069` (shared helpers, zipball marked Node-only), `32dc595` (tree transport and tests), `709e34b` (docs), pushed as `2e34ef0..709e34b`. CI run `46320470416` and Pages run `46320470395` both succeeded on `709e34b`. The Pages HTTP status was not re-fetched for this head; the site still serves only the placeholder.

Still unverified: a real browser run of the tree transport, and the CORS headers of the commits, trees and raw endpoints. Both need the Phase C UI.

- `src/adapters/GitHubTreeLoader.ts`: browser transport. Resolves the ref to an immutable commit SHA, reads the recursive tree from `api.github.com`, rejects `truncated: true`, and downloads only scannable files from `raw.githubusercontent.com` pinned to that SHA. It never contacts codeload and uses no proxy. Credentials are omitted. Concurrency is bounded (default 6, clamped 1..16, non-finite falls back to 6). Each request has its own timeout. Errors are typed.
- Per-file bound, corrected in review: each raw body is capped at its tree-declared size while it is read, and rejected at the first chunk past it. The first draft capped raw reads at `maxFileBytes` and summed the total only after storing every file.
- `src/adapters/githubHttp.ts`, `src/core/archivePath.ts`: shared helpers moved out of the zipball loader and ZIP reader, with no behaviour change intended.
- `src/core/scanTargets.ts`: download filter so the browser does not fetch files no scanner reads.
- New tests: `tests/integration/githubTreeLoader.test.ts`, `tests/unit/scanTargets.test.ts`.
- Not measured: CORS headers of `api.github.com` commits/trees and of `raw.githubusercontent.com`. No real browser run has been done.

## What Kiro built

Kiro IDE authored the specs, steering, scaffold, lifecycle core, scanners, adapters, provider data, fixtures, all tests, the CI and Pages workflows, and both loaders. The React entry point is a placeholder. The sibling **Obituarios** is a separate earlier prototype; its repository, commits and CI do not verify this workspace and were not touched.

## Defects found by running the gates

- `actionsScanner` missed `- uses:` YAML steps. Fixed.
- Duplicated `orchestrator.test.ts`, whose cleanup dropped the AWS source-URL assertion. Restored, now stricter.
- `tsconfig.node.json` lacked `skipLibCheck`; three unused imports.
- Zipball loader assumed browser CORS that codeload does not grant. Fix is local only (above).
- Tree loader first draft did not bound raw bytes per entry while reading. Fixed locally (above).

## Open items

- `hookContext.ts` branch coverage 50 %.
- `npm audit`: 10 dev-dependency vulnerabilities, not triaged.
- No in-Kiro hook execution or MCP evidence (Phase D).
- Phase B task checkboxes in `tasks.md` not ticked until the gate passes.

## Next

Phase B gates are green. Stopped before Phase C for the owner's review of the B gate. Phase C starts with the UI that calls `GitHubTreeLoader` in a browser, which closes the open real-browser check.
